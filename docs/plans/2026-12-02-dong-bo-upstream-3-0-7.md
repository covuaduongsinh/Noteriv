# Kế hoạch: đồng bộ upstream (thejacedev/Noteriv) vào fork — 2026-12-02

## Hiện trạng

- `origin` = covuaduongsinh/Noteriv, `upstream` = thejacedev/Noteriv.
- `upstream/main` (e91aa2b, desktop 3.0.7, mobile 1.3.0) có 179 commit mà `main` chưa có; `main` có 388 commit riêng.
- Merge thử (`git merge-tree`): khoảng 78 file xung đột, tập trung ở:
  - `desktop/src/components/*`, `desktop/src/lib/*`, `desktop/src/app/*`, `desktop/src/styles/*`
  - `desktop/src-tauri/src/commands_git.rs`, `commands_sync.rs`
  - `docs/**`, `README.md`, `.gitignore`, `package-lock.json`, `desktop/package.json`, `mcp/package.json`
  - `app-apk/noteriv.apk` (nhị phân)

## Nguyên tắc giải xung đột

1. Phần của fork (Chặng K, sync worker, import, AI assistant, web build, i18n, thương hiệu) được ưu tiên giữ.
2. Phần upstream lấy: sửa lỗi desktop (đường dẫn Windows, kéo-thả/dán ảnh, line endings), WebDAV sync trên phone, Expo SDK 58, chứng chỉ client, phông Inter/JetBrains Mono, nút New board.
3. `package-lock.json`: không gộp tay; giải xung đột `package.json` rồi sinh lại lock.
4. `app-apk/noteriv.apk`: giữ bản của fork.
5. `docs/**`: gộp nội dung cả hai; giữ cách đặt tên/thương hiệu của fork.

## Các bước

1. Nhánh `covuaduongsinh/k-sync-upstream` từ `main` (không đụng `main`).
2. `git merge upstream/main` (merge commit, giữ lịch sử upstream).
3. Giải xung đột theo nhóm: cấu hình/lock → Rust → lib TS → components → styles → docs.
4. Chạy kiểm thử desktop (vitest, `cargo check`), kiểm thử phone, `tsc`/lint.
5. Đẩy nhánh lên `origin`, mở PR vào `main`, chờ chủ dự án duyệt rồi mới merge.
6. Sau merge: `git pull` ở local `main`, ghi nhận vào memory/handoff.

## Rủi ro

- Nhiều component bị sửa ở cả hai phía → có thể hồi quy giao diện; cần chạy thử app.
- Rust `commands_sync.rs` fork đã sửa cho sync worker → phải giữ các sửa về bảo mật/OOM.
- Chưa kiểm thử được trên điện thoại thật.

## Kết quả thực hiện (2026-12-02)

Đã merge `upstream/main` (e91aa2b) vào nhánh `covuaduongsinh/k-sync-upstream`: ~120 file xung đột đã giải, `package-lock.json` (gốc và phone) sinh lại bằng `npm install --package-lock-only`.

Kiểm chứng: `tsc` sạch ở desktop và mọi workspace; vitest core 592, ui 194, plugins 136, desktop 817 (sau khi bỏ test của module đã chuyển sang packages), web 33; phone 239/239; `cargo check --all-targets` và `cargo test` (git, sync) đạt; `next build` web và desktop đạt khi chạy riêng. Chưa chạy thử app thật, chưa thử trên điện thoại thật.

Quyết định chính:
- Giữ kiến trúc `packages/*` của fork; sửa lỗi upstream chỉ port khi có chỗ tương đương.
- Giữ sửa bảo mật git/sync và quy tắc an toàn sync phone của fork; lấy thêm sửa của upstream (xoá token khỏi lỗi, bỏ `-u` khi push, WebDAV, chứng chỉ client).
- Phone giữ version 1.0.0 (chưa phát hành APK); README giữ bản fork.
- Xoá file upstream không dùng: `PluginSidebarPanel`, `PluginMount`, `ImportModal`, `FootnotesPanel`, `AllPropertiesPanel`, `PropertiesEditor` (desktop), `components/canvas/*`, `desktop/src/locales/*`, `renderers/embeds|base-block|query-block` (ui); xoá test desktop của module đã chuyển sang core/ui.
- `scripts/fonts-css.mjs` sửa để tìm phông cả khi npm hoist lên `node_modules` gốc.

## Việc còn lại (phiên sau)

1. Port giao diện Canvas (link card, picker, nhãn/đầu mũi tên/màu cạnh) và Graph (bộ lọc, nhóm màu, time-lapse) của upstream sang `packages/plugins` + i18n + CSS.
2. Chữ cứng tiếng Anh cần đưa vào i18n: `BoardView` (hỏi xoá thẻ có dòng ẩn), phone WebDAV/chứng chỉ, khoá `phone.boardView.hiddenLines`, `phone.frontmatter.*`, `phone.settings.customRemoteHint*`; sửa chuỗi `phone.setup.*` còn chỉ nói GitHub.
3. Tên bản xung đột WebDAV phone (`(conflict 2026-11-21 14-30-05)`) không khớp `parseConflictCopy` của core.
4. Desktop phải truyền `frontmatterHeads`/`loadAliases` để có gợi ý alias; kiểm tra web hiện thuộc tính ở chế độ đọc (đã ẩn khối YAML).
5. `docs/`: trang upstream mới (`what-syncs.md`, `bases.md`, `from-obsidian.md`…) mô tả desktop upstream, `what-syncs.md` trỏ tới `folder-sync.md` đã xoá; cần rà soát.
6. `mcp/server.json` và `mcpName` vẫn là `thejacedev` (đổi nếu fork tự đăng ký MCP).
7. Port các phần BacklinksPanel/VaultSearch/BookmarksPanel của upstream chưa có (alias trong mention, sắp xếp, nhóm bookmark).

## Đợt xử lý việc còn lại (2026-12-03, PR theo nhánh `covuaduongsinh/k-upstream-followups`)

Đã làm:
- Canvas: link card, thẻ tệp theo loại (note/ảnh/PDF/âm thanh/video), cạnh có nhãn/mũi tên/màu, bộ chọn màu, thêm note từ thư mục. (`packages/plugins/src/canvas/*`)
- Graph: bộ lọc, nhóm màu, time-lapse, bảng chỉnh lực, lưu cài đặt theo vault; logic ở `packages/core/src/graph-model.ts`. Bản `desktop/src/lib/graph-model.ts` cũ đã xoá.
- Phone: i18n toàn bộ màn WebDAV/chứng chỉ, bỏ `tOr`; chuỗi setup nói đủ GitHub/GitLab/Gitea/Forgejo/WebDAV; tên bản xung đột WebDAV dùng `conflictCopyPath` của core, `parseConflictCopy` nhận thêm dạng cũ.
- BoardView: câu hỏi xoá thẻ/cột qua i18n.
- Desktop: `frontmatterHeads` cho adapter, `loadAliases` cho QuickOpen. Web đã hiện thuộc tính ở chế độ đọc.
- Docs: rà khoảng 25 trang cho đúng với fork; build docs không còn link chết.
- Panels: BacklinksPanel (mention theo alias, sắp xếp), VaultSearch (phân biệt hoa thường, sắp xếp, đếm, chép kết quả).
- Sửa: đồng bộ WebDAV/folder bỏ sót `.noteriv/property-types.json` (app ghi file này, danh sách chỉ có `types.json`).

Không đổi: `mcpName`/`mcp/server.json`/`glama.json` còn `thejacedev` vì fork chưa có quy trình tự publish MCP; đổi đồng bộ cả ba nơi nếu sau này publish.

## Còn lại (đợt sau)

1. Desktop (`sync_webdav.rs`) còn đặt tên bản xung đột kiểu cũ `(conflict … 14-30-05)`; core đọc được cả hai dạng, nên đổi sang dạng chung khi tiện.
2. Plugin API: chưa có liệt kê mọi tệp (bộ chọn Canvas chỉ liệt kê note), chưa theo dõi thay đổi vault (thẻ note Canvas không tự cập nhật), `workspace.openFile` chưa nhận trang (thẻ PDF), chưa có lọc đường dẫn bị loại trừ (Graph).
3. BookmarksPanel (nhóm, nhiều loại bookmark): cần chuyển `BookmarkStore` xuống core và đổi mô hình `string[]` của web; mở backlink đúng dòng cần đổi chữ ký `onNoteOpen` ở hai host.
4. Web chưa truyền `loadAliases` cho QuickOpen; desktop chưa mở được link `[[Alias]]`.
5. Upstream có bộ importer Rust (`fs_import_notes`) nhưng giao diện chưa gọi.
6. `docs/views/bases.md` (>1000 dòng) mới sửa phần đầu, chưa đối chiếu từng mục với code.
7. Lỗi chi tiết từng file của WebDAV/Git sync trên phone vẫn tiếng Anh.
8. Chưa kiểm bằng mắt: render Canvas/Graph trên app thật, mở link trong thẻ Canvas, thử WebDAV trên điện thoại thật.

## Đợt xử lý thứ ba (2026-12-03, nhánh `covuaduongsinh/k-followups-2`)

Đã làm:
- Desktop (`sync_webdav.rs`, `sync_folder.rs`) đặt tên bản xung đột theo dạng chung `Note (conflict 2026-11-21 1430).md` (UTC, thêm số khi trùng), giống core và phone.
- Plugin API `1.0.0-draft.12` (tất cả không bắt buộc, ghi ở `docs/plugin-api/v1.md` mục 12): `vault.listFiles`, `vault.onChange`, `vault.excludedPatterns`, `openFile(path, { page })`. Canvas thêm được ảnh/PDF/âm thanh/video qua bộ chọn tệp, thẻ note tự cập nhật; Graph bỏ note bị loại trừ; PDF viewer cuộn tới trang được yêu cầu.
- Bookmark: nhóm và nhiều loại (note, thư mục, tìm kiếm, heading); logic ở `packages/core/src/bookmark-store.ts`, đọc được dữ liệu cũ `string[]`.
- Backlink mở đúng dòng (`onNoteOpen(noteId, line?)`); QuickOpen trên web có alias; desktop mở được `[[Alias]]`.
- Phone: lỗi chi tiết của WebDAV/Git sync qua i18n (`phone.sync.*`), tách mã lỗi khỏi thông báo.
- `docs/views/bases.md` đối chiếu với code của fork.

Đã xét và không làm: importer Rust của upstream (`fs_import_notes`) không có đường nối vào `AppImport` mà không làm giao diện mới; xem phương án ở mục dưới.

## Còn lại (đợt sau)

1. Importer native: thêm prop `nativeImport` tuỳ chọn cho `AppImport` (chỉ desktop truyền, chọn nguồn qua hộp thoại native) để có thêm 6 nguồn: Keep, Roam, Logseq, Bear, Textbundle, CSV, kèm chuỗi i18n.
2. Bookmark: desktop chưa tạo được bookmark heading/tìm kiếm (cần hotkey và nút ngôi sao ở `VaultSearch`); mở bookmark tìm kiếm chưa điền sẵn câu tìm (`VaultSearch` cần `initialQuery`); web chưa có bookmark thư mục.
3. Web: mở attachment từ Canvas chưa được (`page.tsx` web chưa mở attachment theo đường dẫn); backend chưa trả số dòng cho backlink; chưa có luồng thay đổi từ trình duyệt/thiết bị khác.
4. Sandbox plugin cộng đồng chưa có `listFiles`/`onChange`/`excludedPatterns`, và `openFile` trong sandbox bỏ qua tuỳ chọn trang.
5. `![[Alias]]` (embed) chưa nhận alias.
6. Giao diện Bases (`BaseView.tsx`, `mount-base.ts`) còn chữ cứng tiếng Anh.
7. `mcpName`, `mcp/server.json`, `glama.json` còn `thejacedev` (đổi cả ba nếu fork tự publish MCP).
8. Chưa kiểm bằng mắt: render Canvas/Graph/bookmark trên app thật, link và PDF theo trang trong thẻ Canvas, WebDAV và tên bản xung đột trên điện thoại thật.
