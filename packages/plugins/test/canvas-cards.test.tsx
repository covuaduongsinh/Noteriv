import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PluginApi } from "@noteriv/plugin-api";
import { parseCanvas, serializeCanvas, type CanvasData } from "@noteriv/core/canvas-utils";
import { testI18n } from "./i18n";
import { labelsFor } from "../src/canvas";
import { CanvasView } from "../src/canvas/CanvasView";
import { cardColor } from "../src/canvas/CardChrome";
import {
  edgeEndFields,
  folderNotice,
  isVaultImageSrc,
  mimeFor,
  noteCardHtml,
  subpathText,
  wikiLinkNote,
} from "../src/canvas/card-logic";
import type { CanvasServices } from "../src/canvas/services";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

// ─── Pure helpers ───

describe("canvas card logic", () => {
  it("renders a note as sanitized HTML with wiki links the app opens, code left alone", () => {
    const html = noteCardHtml('# Title\n\nSee [[Other note|the other]] and [[Plain]].\n\n`[[not a link]]`\n\n<script>alert(1)</script>', (n) => `${n} more`);
    expect(html).toContain('<span class="md-wikilink" data-target="Other note">the other</span>');
    expect(html).toContain('data-target="Plain">Plain</span>');
    expect(html).toContain("<code>[[not a link]]</code>");
    expect(html).not.toContain("<script");
  });

  it("cuts a long note and says how much is left", () => {
    const long = Array.from({ length: 305 }, (_, i) => `line ${i}`).join("\n\n");
    expect(noteCardHtml(long, (n) => `… ${n} more lines`)).toMatch(/embed-truncated">… \d+ more lines</);
  });

  it("tells vault pictures from web addresses", () => {
    expect(isVaultImageSrc("attachments/a.png")).toBe(true);
    expect(isVaultImageSrc("https://x.test/a.png")).toBe(false);
    expect(isVaultImageSrc("data:image/png;base64,AA")).toBe(false);
    expect(isVaultImageSrc("/api/attachments/1")).toBe(false);
    expect(isVaultImageSrc("")).toBe(false);
  });

  it("finds the note a wiki link points at, by name or by path, ignoring the heading", () => {
    const paths = ["Projects/Plan.md", "Daily/2026-01-01.md"];
    expect(wikiLinkNote(paths, "Plan#Goals")).toBe("Projects/Plan.md");
    expect(wikiLinkNote(paths, "Daily/2026-01-01")).toBe("Daily/2026-01-01.md");
    expect(wikiLinkNote(paths, "Missing")).toBeNull();
    expect(wikiLinkNote(paths, "#only-heading")).toBeNull();
  });

  it("keeps only the edge ends that differ from the format's default", () => {
    expect(edgeEndFields("none", "arrow")).toEqual({ fromEnd: undefined, toEnd: undefined });
    expect(edgeEndFields("none", "none")).toEqual({ fromEnd: undefined, toEnd: "none" });
    expect(edgeEndFields("arrow", "arrow")).toEqual({ fromEnd: "arrow", toEnd: undefined });
  });

  it("words a card's subpath, a PDF page in the app's language", () => {
    expect(subpathText("#page=3", (n) => `trang ${n}`)).toBe("trang 3");
    expect(subpathText("#Goals", (n) => `p${n}`)).toBe("Goals");
    expect(subpathText(undefined, (n) => `p${n}`)).toBe("");
  });

  it("knows the media type of the files a card plays", () => {
    expect(mimeFor("a/b.MP3")).toBe("audio/mpeg");
    expect(mimeFor("doc.pdf")).toBe("application/pdf");
    expect(mimeFor("x.bin")).toBe("application/octet-stream");
  });

  it("words what adding a folder did", () => {
    const text = { folderEmpty: "empty", noneAdded: "none.", added: (n: number) => `added ${n}.`, skipped: (n: number) => `${n} skipped.` };
    expect(folderNotice(text, 0, 0, 0)).toBe("empty");
    expect(folderNotice(text, 2, 0, 2)).toBe("none. 2 skipped.");
    expect(folderNotice(text, 3, 2, 1)).toBe("added 2. 1 skipped.");
    expect(folderNotice(text, 3, 3, 0)).toBe("added 3.");
  });

  it("colours a card by preset name or by a colour of one's own", () => {
    expect(cardColor("1")).toEqual({ name: "red", style: {} });
    expect(cardColor("#ff8800").name).toBeUndefined();
    expect(cardColor("#ff8800").style.borderColor).toBe("#ff8800");
    expect(cardColor(undefined)).toEqual({ name: undefined, style: {} });
  });

  it("has every label in both languages, with plurals", () => {
    for (const locale of ["en", "vi"] as const) {
      const labels = labelsFor({ i18n: testI18n(locale) } as unknown as PluginApi);
      expect(labels.folder.notes(2)).toContain("2");
      expect(labels.notice.added(1)).toContain("1");
      expect(labels.card.pageOf(1, 4)).toContain("4");
      expect(labels.colors.red).toBeTruthy();
    }
    const en = labelsFor({ i18n: testI18n("en") } as unknown as PluginApi);
    expect(en.folder.notes(1)).toBe("1 note");
    expect(en.notice.skipped(2)).toBe("2 were already on the canvas.");
  });
});

// ─── The view ───

const labels = labelsFor({ i18n: testI18n("en") } as unknown as PluginApi);

function fakeServices(notes: Record<string, string> = {}): CanvasServices & { [K in keyof CanvasServices]: ReturnType<typeof vi.fn> } {
  const s = {
    notes: vi.fn(async () => Object.keys(notes).map((path) => ({ path, name: path.split("/").pop()!.replace(/\.md$/, "") }))),
    note: vi.fn(async (ref: string) => (ref in notes ? { path: ref, name: ref.split("/").pop()!.replace(/\.md$/, ""), content: notes[ref] } : null)),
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
  return s as never;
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

async function render(data: CanvasData, services = fakeServices()) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const onChange = vi.fn();
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(CanvasView, { content: serializeCanvas(data), onChange, services, labels }));
  });
  await wait(10);
  const el = host;
  /** The canvas as written last (flushed on unmount when still inside the debounce). */
  const written = async () => {
    await act(async () => root!.unmount());
    root = null;
    return parseCanvas(onChange.mock.calls.at(-1)![0] as string);
  };
  return { el, services, onChange, written };
}

const node = (over: Record<string, unknown>) => ({ x: 0, y: 0, width: 300, height: 200, ...over }) as CanvasData["nodes"][number];

function contextMenu(target: Element) {
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
}
function menuItem(el: HTMLElement, text: string) {
  return [...el.querySelectorAll<HTMLButtonElement>(".canvas-context-item")].find((b) => b.textContent === text)!;
}

describe("canvas view (upstream 3.0.7 port)", () => {
  it("draws an edge's label and arrow heads, and changes its ends from the edge menu", async () => {
    const data: CanvasData = {
      nodes: [node({ id: "a", type: "text", text: "A" }), node({ id: "b", type: "text", text: "B", x: 600 })],
      edges: [{ id: "e", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left", label: "depends on", fromEnd: "arrow" }],
    };
    const { el, written } = await render(data);
    expect(el.querySelector(".canvas-edge-label")!.textContent).toBe("depends on");
    expect(el.querySelectorAll(".canvas-edge-arrowhead")).toHaveLength(2);

    await act(async () => contextMenu(el.querySelector(".canvas-edge path")!));
    expect(menuItem(el, "Arrows at Both Ends").className).toContain("active");
    await act(async () => menuItem(el, "No Arrows").click());
    expect(el.querySelectorAll(".canvas-edge-arrowhead")).toHaveLength(0);
    const edge = (await written()).edges[0];
    expect(edge.toEnd).toBe("none");
    expect(edge.fromEnd).toBeUndefined();
  });

  it("types an edge's label in a box after a double-click", async () => {
    const data: CanvasData = {
      nodes: [node({ id: "a", type: "text" }), node({ id: "b", type: "text", x: 600 })],
      edges: [{ id: "e", fromNode: "a", toNode: "b" }],
    };
    const { el, written } = await render(data);
    await act(async () => el.querySelector(".canvas-edge path")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    const input = el.querySelector<HTMLInputElement>(".canvas-edge-label-input")!;
    expect(input.placeholder).toBe("Label");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "uses");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((await written()).edges[0].label).toBe("uses");
  });

  it("colours a card with a preset from its menu", async () => {
    const { el, written } = await render({ nodes: [node({ id: "a", type: "text", text: "A" })], edges: [] });
    await act(async () => contextMenu(el.querySelector(".canvas-node-text")!));
    await act(async () => el.querySelector<HTMLElement>('.canvas-color-dot[title="Green"]')!.click());
    expect(el.querySelector(".canvas-node-text")!.getAttribute("data-color")).toBe("green");
    expect((await written()).nodes[0].color).toBe("4");
  });

  it("shows a web page card and opens it outside the app", async () => {
    const { el, services } = await render({ nodes: [node({ id: "l", type: "link", url: "https://example.com/a/b" })], edges: [] });
    expect(el.querySelector(".canvas-link-host")!.textContent).toBe("example.com");
    expect(el.querySelector(".canvas-link-url")!.textContent).toBe("https://example.com/a/b");
    await act(async () => el.querySelector<HTMLButtonElement>(".canvas-link-body .canvas-card-button")!.click());
    expect(services.openWebPage).toHaveBeenCalledWith("https://example.com/a/b");
  });

  it("adds a web page card from the address prompt, refusing what is not an address", async () => {
    const { el, written } = await render({ nodes: [], edges: [] });
    await act(async () => el.querySelector<HTMLButtonElement>('button[title="Add web page"]')!.click());
    const input = el.querySelector<HTMLInputElement>(".canvas-prompt-input")!;
    const type = async (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const add = () => [...el.querySelectorAll<HTMLButtonElement>(".canvas-prompt button")].find((b) => b.textContent === "Add")!;
    await type("not an address");
    await act(async () => add().click());
    expect(el.querySelector(".canvas-prompt-error")).not.toBeNull();
    await type("example.org/page");
    await act(async () => add().click());
    expect(el.querySelector(".canvas-prompt")).toBeNull();
    const [card] = (await written()).nodes;
    expect(card.type).toBe("link");
    expect(card.url).toBe("https://example.org/page");
  });

  it("makes a web page card of a pasted address", async () => {
    const { el, written } = await render({ nodes: [], edges: [] });
    await act(async () => {
      const paste = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
      Object.defineProperty(paste, "clipboardData", { value: { getData: () => "https://paste.example.com/x" } });
      window.dispatchEvent(paste);
    });
    expect(el.querySelector(".canvas-node-link")).not.toBeNull();
    expect((await written()).nodes[0].url).toBe("https://paste.example.com/x");
  });

  it("shows a note card narrowed to one heading, and opens wiki links in it", async () => {
    const services = fakeServices({ "Plan.md": "# Plan\n\nintro\n\n## Goals\n\nShip [[Roadmap]]\n\n## Later\n\nnot shown" });
    const { el } = await render({ nodes: [node({ id: "f", type: "file", file: "Plan.md", subpath: "#Goals" })], edges: [] }, services);
    const card = el.querySelector(".canvas-node-file")!;
    expect(card.getAttribute("data-kind")).toBe("note");
    expect(card.querySelector(".file-name")!.textContent).toBe("Plan › Goals");
    expect(card.textContent).toContain("Ship");
    expect(card.textContent).not.toContain("not shown");
    const link = card.querySelector(".md-wikilink")!;
    await act(async () => link.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    expect(services.openWikiLink).toHaveBeenCalledWith("Roadmap");

    // The heading button lists the note's headings; "Whole note" takes the narrowing off.
    await act(async () => card.querySelector<HTMLButtonElement>('.canvas-card-tool[title="Show one heading"]')!.click());
    const items = [...el.querySelectorAll(".canvas-heading-menu .canvas-context-item")].map((b) => b.textContent);
    expect(items).toEqual(["Whole note", "Plan", "Goals", "Later"]);
    await act(async () => el.querySelector<HTMLButtonElement>(".canvas-heading-menu .canvas-context-item")!.click());
    expect(el.querySelector(".canvas-node-file")!.textContent).toContain("not shown");
  });

  it("shows other files by kind: a picture, a player, a PDF that cannot be read, an unknown file with Open", async () => {
    const services = fakeServices();
    const { el } = await render(
      {
        nodes: [
          node({ id: "i", type: "file", file: "pics/cat.png" }),
          node({ id: "s", type: "file", file: "rec/memo.mp3", x: 400 }),
          node({ id: "p", type: "file", file: "docs/paper.pdf", x: 800 }),
          node({ id: "o", type: "file", file: "data/archive.zip", x: 1200 }),
        ],
        edges: [],
      },
      services
    );
    const byKind = (kind: string) => el.querySelector(`.canvas-node-file[data-kind="${kind}"]`)!;
    expect(byKind("image").querySelector("img")!.getAttribute("src")).toBe("url:pics/cat.png");
    expect(byKind("audio").querySelector(".canvas-card-button")!.textContent).toBe("Play sound");
    expect(byKind("pdf").textContent).toContain("This PDF could not be read.");
    const other = byKind("other");
    expect(other.textContent).toContain("archive.zip");
    await act(async () => other.querySelector<HTMLButtonElement>(".canvas-card-other .canvas-card-button")!.click());
    expect(services.openFile).toHaveBeenCalledWith("data/archive.zip");
  });

  it("adds a card for each note of a folder, skipping those already there", async () => {
    const services = fakeServices({ "Inbox/a.md": "a", "Inbox/b.md": "b", "Other/c.md": "c" });
    const { el, written } = await render({ nodes: [node({ id: "f", type: "file", file: "Inbox/a.md" })], edges: [] }, services);
    await act(async () => el.querySelector<HTMLButtonElement>('button[title="Add notes from a folder"]')!.click());
    await wait(10);
    const rows = [...el.querySelectorAll<HTMLButtonElement>(".canvas-file-picker-item")];
    expect(rows.map((r) => r.textContent)).toEqual(["Inbox2 notes", "Other1 note"]);
    await act(async () => rows[0].click());
    expect(el.querySelector(".canvas-notice")!.textContent).toBe("Added 1 note. 1 was already on the canvas.");
    expect((await written()).nodes.map((n) => n.file)).toEqual(["Inbox/a.md", "Inbox/b.md"]);
  });

  it("keeps a card of an unknown kind and says so", async () => {
    const json = JSON.stringify({ nodes: [{ id: "u", type: "chart", x: 0, y: 0, width: 200, height: 100, series: [1, 2] }], edges: [] });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(CanvasView, { content: json, onChange: vi.fn(), services: fakeServices(), labels })));
    expect(host.querySelector(".canvas-node-unknown")!.textContent).toBe("A “chart” card, which this version cannot show");
  });
});
