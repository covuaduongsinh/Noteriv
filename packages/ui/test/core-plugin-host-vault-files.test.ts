import { describe, expect, it, vi } from "vitest";
import type { AttachmentViewerContext, OpenFileOptions, PluginApi } from "@noteriv/plugin-api";
import { MemoryVaultAdapter } from "@noteriv/core/memory-vault-adapter";
import type { PluginStateStore } from "@noteriv/core/plugin-registry";
import { createCorePluginHost, vaultFileKind, type PluginHostVaultAdapter } from "../src/plugins";

// Plugin API draft.12: `vault.listFiles`, `vault.onChange`, `vault.excludedPatterns`, `workspace.openFile(path, { page })`.

function memoryStore(): PluginStateStore {
  let state: Record<string, boolean> = {};
  return { load: async () => ({ ...state }), save: async (s) => void (state = { ...s }) };
}

const editor = {
  getContent: () => "",
  setContent: vi.fn(),
  insertAtCursor: vi.fn(),
  getSelection: () => "",
  replaceSelection: vi.fn(),
  getCursorPosition: () => ({ line: 0, ch: 0 }),
  setCursor: vi.fn(),
};

/** A host running one plugin that hands its api out; `adapter` may carry the plugin extras. */
async function start(adapter: PluginHostVaultAdapter, vaultPath: string | null = null) {
  let api: PluginApi | null = null;
  const openFile = vi.fn(async (_path: string, _options?: OpenFileOptions) => true);
  const host = createCorePluginHost({
    adapter,
    platform: vaultPath ? "desktop" : "web",
    vaultPath,
    editor,
    getCurrentFile: () => null,
    openFile,
    notify: vi.fn(),
    loadPluginSettings: async () => ({}),
    savePluginSettings: async () => undefined,
    stateStore: memoryStore(),
    plugins: [
      {
        id: "probe",
        name: "probe",
        description: "probe",
        defaultEnabled: true,
        load: async () => ({
          default: {
            onload(a: PluginApi) {
              api = a;
            },
          },
        }),
      },
    ],
  });
  await host.init();
  if (!api) throw new Error("plugin did not load");
  return { host, api: api as PluginApi, openFile };
}

describe("vault.listFiles", () => {
  it("without a listing of the adapter's own: the notes and the pictures it knows, with their kinds", async () => {
    const adapter = new MemoryVaultAdapter({ "Plan.md": "x", "Daily/today.md": "y" });
    await adapter.saveAttachment("cat.png", new Blob(["png"]));
    const { api } = await start(adapter);
    const files = await api.vault.listFiles!();
    expect(files).toEqual(
      expect.arrayContaining([
        { path: "Plan.md", name: "Plan.md", kind: "note" },
        { path: "Daily/today.md", name: "today.md", kind: "note" },
        { path: "attachments/cat.png", name: "cat.png", kind: "image" },
      ])
    );
    expect(files).toHaveLength(3);
  });

  it("uses the adapter's listing, with kinds from the name (web attachments carry it after #) and sizes", async () => {
    const adapter = Object.assign(new MemoryVaultAdapter(), {
      listFiles: async () => [
        { path: "Plan.md", name: "Plan.md" },
        { path: "docs/paper.pdf", name: "paper.pdf" },
        { path: "/api/v1/vaults/v/attachments/9/download#memo%201.mp3", name: "memo 1.mp3", size: 1200 },
        { path: "clips/a.webm", name: "a.webm" },
        { path: "data/archive.zip", name: "archive.zip" },
      ],
    });
    const { api } = await start(adapter);
    expect(await api.vault.listFiles!()).toEqual([
      { path: "Plan.md", name: "Plan.md", kind: "note" },
      { path: "docs/paper.pdf", name: "paper.pdf", kind: "pdf" },
      { path: "/api/v1/vaults/v/attachments/9/download#memo%201.mp3", name: "memo 1.mp3", kind: "audio", size: 1200 },
      { path: "clips/a.webm", name: "a.webm", kind: "video" },
      { path: "data/archive.zip", name: "archive.zip", kind: "other" },
    ]);
  });

  it("tells a kind from the path when the name has no extension", () => {
    expect(vaultFileKind("Plan", "Plan.md")).toBe("note");
    expect(vaultFileKind("notes", "notes")).toBe("other");
  });
});

describe("vault.onChange", () => {
  it("hears writes through the API, what the app saves, creates and deletes, and the adapter's own feed", async () => {
    const adapter = new MemoryVaultAdapter({ "a.md": "a" });
    const { host, api } = await start(adapter);
    const heard: string[] = [];
    const stop = api.vault.onChange!((path) => heard.push(path));

    await api.vault.write("b.md", "new");
    host.emit("file-save", "a.md");
    host.emit("file-create", "c.md");
    host.emit("file-delete", "d.md");
    host.emit("vault-change");
    expect(heard).toEqual(expect.arrayContaining(["b.md", "a.md", "c.md", "d.md"]));

    heard.length = 0;
    // Changed outside the API (another program, a sync): the adapter's watch reports it.
    await adapter.writeNote("a.md", "changed elsewhere");
    expect(heard).toEqual(["a.md"]);

    heard.length = 0;
    stop();
    await adapter.writeNote("a.md", "again");
    host.emit("file-save", "a.md");
    expect(heard).toEqual([]);
  });

  it("gives desktop changes as vault paths, and stops watching when the plugin stops", async () => {
    let feed: ((id: string) => void) | null = null;
    const stopWatch = vi.fn();
    const adapter = Object.assign(new MemoryVaultAdapter(), {
      watch: (onChange: (id: string) => void) => {
        feed = onChange;
        return stopWatch;
      },
    });
    const { host, api } = await start(adapter, "C:\\Vault");
    const heard: string[] = [];
    api.vault.onChange!((path) => heard.push(path));
    expect(feed).not.toBeNull();
    feed!("C:\\Vault\\Notes\\a.md");
    expect(heard).toEqual(["Notes/a.md"]);

    await host.registry.setEnabled("probe", false);
    expect(stopWatch).toHaveBeenCalledTimes(1);
    host.emit("file-save", "Notes/a.md");
    expect(heard).toEqual(["Notes/a.md"]);
  });

  it("keeps a handler that throws from reaching the app", async () => {
    const { host, api } = await start(new MemoryVaultAdapter());
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    api.vault.onChange!(() => {
      throw new Error("boom");
    });
    expect(() => host.emit("file-save", "a.md")).not.toThrow();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("vault.excludedPatterns", () => {
  it("is empty where the vault has no such setting, and the adapter's patterns otherwise", async () => {
    expect(await (await start(new MemoryVaultAdapter())).api.vault.excludedPatterns!()).toEqual([]);
    const adapter = Object.assign(new MemoryVaultAdapter(), { excludedPatterns: async () => ["Archive", "", "*.tmp"] });
    expect(await (await start(adapter)).api.vault.excludedPatterns!()).toEqual(["Archive", "*.tmp"]);
    const failing = Object.assign(new MemoryVaultAdapter(), { excludedPatterns: async () => Promise.reject(new Error("x")) });
    expect(await (await start(failing)).api.vault.excludedPatterns!()).toEqual([]);
  });
});

describe("workspace.openFile with a page", () => {
  it("passes the page to the app and to the attachment viewer that mounts for the file, once", async () => {
    const { host, api, openFile } = await start(new MemoryVaultAdapter());
    const seen: AttachmentViewerContext[] = [];
    api.ui.registerAttachmentViewer({ id: "pdf", match: (f) => f.name.endsWith(".pdf"), mount: (_el, ctx) => void seen.push(ctx) });
    const viewer = host.getContributions().attachmentViewers[0];
    const ctx = (target: string) => ({ target, name: target.split("/").pop()!, close: () => undefined });

    await api.workspace.openFile("docs/paper.pdf", { page: 3 });
    expect(openFile).toHaveBeenLastCalledWith("docs/paper.pdf", { page: 3 });
    viewer.mount(document.createElement("div"), ctx("docs/paper.pdf"));
    viewer.mount(document.createElement("div"), ctx("docs/paper.pdf"));
    expect(seen.map((c) => c.page)).toEqual([3, undefined]);

    // The old signature still works; a page that is no page is not kept.
    await api.workspace.openFile("Plan.md");
    expect(openFile).toHaveBeenLastCalledWith("Plan.md");
    await api.workspace.openFile("docs/paper.pdf", { page: 0 });
    viewer.mount(document.createElement("div"), ctx("docs/paper.pdf"));
    expect(seen.at(-1)!.page).toBeUndefined();

    // A web attachment is matched by its URL, whatever name follows the #.
    await api.workspace.openFile("/api/v1/vaults/v/attachments/9/download#paper.pdf", { page: 2 });
    viewer.mount(document.createElement("div"), ctx("/api/v1/vaults/v/attachments/9/download"));
    expect(seen.at(-1)!.page).toBe(2);
  });

  it("forgets a page whose viewer did not mount in time", async () => {
    vi.useFakeTimers();
    try {
      const { host, api } = await start(new MemoryVaultAdapter());
      const seen: (number | undefined)[] = [];
      api.ui.registerAttachmentViewer({ id: "pdf", match: () => true, mount: (_el, ctx) => void seen.push(ctx.page) });
      await api.workspace.openFile("a.pdf", { page: 5 });
      vi.advanceTimersByTime(11_000);
      host.getContributions().attachmentViewers[0].mount(document.createElement("div"), { target: "a.pdf", name: "a.pdf", close: () => undefined });
      expect(seen).toEqual([undefined]);
    } finally {
      vi.useRealTimers();
    }
  });
});
