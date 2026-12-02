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
