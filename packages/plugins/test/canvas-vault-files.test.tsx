// Canvas and Graph over the Plugin API draft.12 additions: every file of the vault in the file picker, note cards that
// follow changes made elsewhere, PDF cards opened at their page, and the Graph leaving out excluded files.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PluginApi, VaultApi } from "@noteriv/plugin-api";
import { parseCanvas, serializeCanvas, type CanvasData } from "@noteriv/core/canvas-utils";
import { testI18n } from "./i18n";
import { labelsFor } from "../src/canvas";
import { CanvasView } from "../src/canvas/CanvasView";
import { cardFileName, isAttachmentRef, mimeFor } from "../src/canvas/card-logic";
import { pluginCanvasServices, type CanvasServices } from "../src/canvas/services";
import { loadGraphNotes } from "../src/graph/GraphView";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

const WEB_PDF = "/api/v1/vaults/v1/attachments/a9/download#Paper%20one.pdf";

describe("card file names", () => {
  it("reads the name a web attachment carries after #, and the last part of a vault path", () => {
    expect(cardFileName(WEB_PDF)).toBe("Paper one.pdf");
    expect(isAttachmentRef(WEB_PDF)).toBe(true);
    expect(cardFileName("docs/C#/notes.md")).toBe("notes.md");
    expect(isAttachmentRef("docs/C#.md")).toBe(false);
    expect(cardFileName("C:\\Vault\\rec\\memo.mp3")).toBe("memo.mp3");
    expect(cardFileName("/api/v1/vaults/v1/attachments/a9/download#bad%E0")).toBe("bad%E0");
    expect(mimeFor("/api/v1/vaults/v1/attachments/a9/download#memo.mp3")).toBe("audio/mpeg");
    expect(mimeFor("rec/memo.mp3")).toBe("audio/mpeg");
  });
});

// ─── The view ───

const labels = labelsFor({ i18n: testI18n("en") } as unknown as PluginApi);

type Files = { path: string; name: string; kind: "note" | "image" | "audio" | "video" | "pdf" | "other" }[];

function fakeServices(opts: { notes?: Record<string, string>; files?: Files | null } = {}) {
  const notes = opts.notes ?? {};
  const listeners = new Set<(path: string) => void>();
  const s = {
    notes: vi.fn(async () => Object.keys(notes).map((path) => ({ path, name: path.split("/").pop()!.replace(/\.md$/, "") }))),
    files: vi.fn(async () => opts.files ?? null),
    note: vi.fn(async (ref: string) => (ref in notes ? { path: ref, name: ref.split("/").pop()!.replace(/\.md$/, ""), content: notes[ref] } : null)),
    onFileChange: vi.fn((listener: (path: string) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
    openNote: vi.fn(),
    openFile: vi.fn(async () => true),
    openWikiLink: vi.fn(),
    openWebPage: vi.fn(),
    images: vi.fn(async () => []),
    imageUrl: vi.fn(async (t: string) => `url:${t}`),
    fileBytes: vi.fn(async () => null),
    uploadImage: vi.fn(async () => "x"),
    loadPdfjs: vi.fn(async () => ({ GlobalWorkerOptions: { workerSrc: "" }, getDocument: () => ({ promise: Promise.reject(new Error("no")) }) })),
  };
  /** Tells the canvas a file changed elsewhere. */
  const change = (path: string) => act(async () => listeners.forEach((l) => l(path)));
  return { services: s as unknown as CanvasServices & typeof s, notes, listeners, change };
}

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));

async function render(data: CanvasData, services: CanvasServices) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const onChange = vi.fn();
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(CanvasView, { content: serializeCanvas(data), onChange, services, labels }));
  });
  await wait(10);
  const el = host;
  const written = async () => {
    await act(async () => root!.unmount());
    root = null;
    return parseCanvas(onChange.mock.calls.at(-1)![0] as string);
  };
  return { el, written };
}

const node = (over: Record<string, unknown>) => ({ x: 0, y: 0, width: 300, height: 200, ...over }) as CanvasData["nodes"][number];

async function openFilePicker(el: HTMLElement) {
  await act(async () => el.querySelector<HTMLButtonElement>('button[title="Add file node"]')!.click());
  await wait(10);
  return [...el.querySelectorAll<HTMLButtonElement>(".canvas-file-picker-item")];
}

describe("canvas file picker", () => {
  it("lists every file of the vault and adds a card of the picked file's kind", async () => {
    const { services } = fakeServices({
      files: [
        { path: "Plan.md", name: "Plan.md", kind: "note" },
        { path: "docs/paper.pdf", name: "paper.pdf", kind: "pdf" },
        { path: WEB_PDF.replace("Paper%20one.pdf", "memo.mp3"), name: "memo.mp3", kind: "audio" },
      ],
    });
    const { el, written } = await render({ nodes: [], edges: [] }, services);
    const rows = await openFilePicker(el);
    expect(el.querySelector<HTMLInputElement>(".canvas-file-picker-header input")!.placeholder).toBe("Search files...");
    expect(rows.map((r) => r.textContent)).toEqual(["PlanPlan.md", "paper.pdfdocs/paper.pdf", "memo.mp3"]);
    await act(async () => rows[1].click());
    const added = (await written()).nodes;
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ type: "file", file: "docs/paper.pdf", width: 300, height: 400 });
    expect(services.notes).not.toHaveBeenCalled();
  });

  it("filters by name and says so when nothing matches", async () => {
    const { services } = fakeServices({ files: [{ path: "rec/memo.mp3", name: "memo.mp3", kind: "audio" }] });
    const { el } = await render({ nodes: [], edges: [] }, services);
    await openFilePicker(el);
    const input = el.querySelector<HTMLInputElement>(".canvas-file-picker-header input")!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(input, "zzz");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(el.querySelector(".canvas-picker-empty")!.textContent).toBe("No matching files");
  });

  it("lists the notes where the vault cannot list its files", async () => {
    const { services } = fakeServices({ notes: { "Inbox/a.md": "a" }, files: null });
    const { el } = await render({ nodes: [], edges: [] }, services);
    const rows = await openFilePicker(el);
    expect(el.querySelector<HTMLInputElement>(".canvas-file-picker-header input")!.placeholder).toBe("Search notes...");
    expect(rows.map((r) => r.textContent)).toEqual(["aInbox/a.md"]);
  });
});

describe("canvas cards and the vault", () => {
  it("reads a note card again when its note changes elsewhere, not for other files, and stops listening when closed", async () => {
    const fake = fakeServices({ notes: { "Plan.md": "first text" } });
    const { el } = await render({ nodes: [node({ id: "n", type: "file", file: "Plan.md" })], edges: [] }, fake.services);
    expect(el.querySelector(".canvas-node-file")!.textContent).toContain("first text");
    const reads = fake.services.note.mock.calls.length;

    fake.notes["Plan.md"] = "edited in another tab";
    await fake.change("Other.md");
    expect(fake.services.note.mock.calls.length).toBe(reads);
    await fake.change("Plan.md");
    await wait(10);
    expect(el.querySelector(".canvas-node-file")!.textContent).toContain("edited in another tab");

    await act(async () => root!.unmount());
    root = null;
    expect(fake.listeners.size).toBe(0);
  });

  it("shows a web attachment by the name it carries, and opens a PDF card at its page", async () => {
    const { services } = fakeServices();
    const { el } = await render(
      {
        nodes: [
          node({ id: "p", type: "file", file: "docs/paper.pdf", subpath: "#page=3" }),
          node({ id: "w", type: "file", file: WEB_PDF, x: 400 }),
        ],
        edges: [],
      },
      services
    );
    const cards = [...el.querySelectorAll<HTMLElement>(".canvas-node-file")];
    expect(cards[1].getAttribute("data-kind")).toBe("pdf");
    expect(cards[1].querySelector(".file-name")!.textContent).toBe("Paper one.pdf");

    await act(async () => cards[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(services.openFile).toHaveBeenLastCalledWith("docs/paper.pdf", { page: 3 });
    await act(async () => cards[1].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(services.openFile).toHaveBeenLastCalledWith(WEB_PDF);
  });
});

describe("canvas services over the plugin API", () => {
  const baseVault = {
    resolve: vi.fn(async (ref: string) => (ref.endsWith(".md") ? ref : null)),
  };

  it("lists files and hears changes where the host offers it; nothing to list or hear otherwise", async () => {
    const stop = vi.fn();
    const withExtras = pluginCanvasServices({
      vault: {
        ...baseVault,
        listFiles: async () => [{ path: "a.pdf", name: "a.pdf", kind: "pdf", size: 3 }],
        onChange: vi.fn(() => stop),
      },
    } as unknown as PluginApi);
    expect(await withExtras.files!()).toEqual([{ path: "a.pdf", name: "a.pdf", kind: "pdf" }]);
    withExtras.onFileChange!(() => undefined)();
    expect(stop).toHaveBeenCalled();

    const plain = pluginCanvasServices({ vault: baseVault } as unknown as PluginApi);
    expect(await plain.files!()).toBeNull();
    expect(() => plain.onFileChange!(() => undefined)()).not.toThrow();
  });

  it("opens a file with the page it is given, and as before without one", async () => {
    const openFile = vi.fn(async () => true);
    const services = pluginCanvasServices({ vault: baseVault, workspace: { openFile } } as unknown as PluginApi);
    await services.openFile("docs/paper.pdf", { page: 4 });
    expect(openFile).toHaveBeenLastCalledWith("docs/paper.pdf", { page: 4 });
    await services.openFile("Plan.md");
    expect(openFile).toHaveBeenLastCalledWith("Plan.md");
  });
});

describe("graph and excluded files", () => {
  const vault = (excluded?: string[]) =>
    ({
      readAll: async () => [
        { path: "Hub.md", content: "[[Old]] [[Keep]]" },
        { path: "Keep.md", content: "" },
        { path: "Archive/Old.md", content: "[[Hub]]" },
        { path: "scratch.tmp.md", content: "" },
      ],
      ...(excluded ? { excludedPatterns: async () => excluded } : {}),
    }) as unknown as VaultApi;

  it("leaves out what the vault's excluded patterns name", async () => {
    expect((await loadGraphNotes(vault(["Archive", "*.tmp.md"]))).map((n) => n.path)).toEqual(["Hub.md", "Keep.md"]);
  });

  it("keeps every note where the host has no such setting", async () => {
    expect((await loadGraphNotes(vault())).map((n) => n.path)).toHaveLength(4);
  });
});
