import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryVaultAdapter } from "@noteriv/core/memory-vault-adapter";
import type { VaultAdapter } from "@noteriv/core/vault-adapter";
import { BacklinksPanel, BookmarksPanel, CommandPalette, OutgoingLinksPanel, QuickOpen, TagPane, aliasesFromHeads } from "../src/panels";

// Panels are rendered for real (react-dom + jsdom) against the in-memory vault, so what is asserted is what a user
// would see and click, not component internals.

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no layout, hence no scrollIntoView; the lists call it to keep the active row visible.
  Element.prototype.scrollIntoView = () => {};
});

let root: Root | null = null;
let host: HTMLElement | null = null;

async function render(element: ReactElement): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(element);
  });
  return host;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function text(el: Element | null): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function press(el: Element, key: string) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

const note = (path: string) => ({ id: path, path, name: path.split("/").pop()! });

describe("BookmarksPanel", () => {
  const file = (target: string, group?: string) => ({ kind: "file" as const, target, ...(group ? { group } : {}) });

  it("lists bookmarks with the host's labels, opens and removes", async () => {
    const onOpen = vi.fn();
    const onChange = vi.fn();
    const store = { items: [file("/v/a/One.md"), file("/v/Two.md")], groups: [] };
    const el = await render(
      createElement(BookmarksPanel, {
        store,
        vaultPath: "/v",
        currentTarget: "/v/Two.md",
        onOpen,
        onChange,
        labels: { title: "Dấu trang", remove: "Bỏ" },
      })
    );
    expect(text(el.querySelector(".bm-header-label"))).toBe("Dấu trang");
    expect(text(el.querySelector(".bm-header-count"))).toBe("2");
    expect([...el.querySelectorAll(".bm-item-name")].map(text)).toEqual(["One", "Two"]);
    expect(text(el.querySelector(".bm-item-path"))).toBe("a");
    expect(el.querySelector(".bm-item-active")?.getAttribute("title")).toBe("/v/Two.md");
    // No group yet: no group menu on the rows.
    expect(el.querySelector(".bm-group-select")).toBeNull();

    await act(async () => (el.querySelectorAll<HTMLElement>(".bm-item")[0]).click());
    expect(onOpen).toHaveBeenCalledWith(file("/v/a/One.md"));

    await act(async () => (el.querySelector<HTMLElement>(".bm-remove-btn[title='Bỏ']"))!.click());
    expect(onChange).toHaveBeenCalledWith({ items: [file("/v/Two.md")], groups: [] });
    expect(onOpen).toHaveBeenCalledTimes(1); // removing does not also open
  });

  it("shows groups and every kind, moves a bookmark and removes a group", async () => {
    const onChange = vi.fn();
    const store = {
      groups: ["Work"],
      items: [
        file("/v/Plan.md", "Work"),
        { kind: "folder" as const, target: "/v/Projects" },
        { kind: "search" as const, target: "tag:#x" },
        { kind: "heading" as const, target: "/v/Plan.md#Goals" },
      ],
    };
    const el = await render(createElement(BookmarksPanel, { store, vaultPath: "/v", currentTarget: null, onOpen: vi.fn(), onChange }));
    expect([...el.querySelectorAll(".bm-list > .bm-item .bm-item-name")].map(text)).toEqual(["Projects", "tag:#x", "Goals"]);
    expect([...el.querySelectorAll(".bm-list > .bm-item .bm-item-path")].map(text)).toEqual(["Folder", "Search", "Plan"]);
    expect(text(el.querySelector(".bm-group-name"))).toBe("Work");
    expect([...el.querySelectorAll(".bm-group .bm-item-name")].map(text)).toEqual(["Plan"]);

    const select = el.querySelector<HTMLSelectElement>(".bm-list > .bm-item .bm-group-select")!;
    await act(async () => {
      select.value = "Work";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ ...store, items: [store.items[0], { ...store.items[1], group: "Work" }, store.items[2], store.items[3]] });

    await act(async () => el.querySelector<HTMLElement>(".bm-group-remove")!.click());
    expect(onChange).toHaveBeenLastCalledWith({ groups: [], items: [file("/v/Plan.md"), ...store.items.slice(1)] });

    // A group is folded away and opened again.
    await act(async () => el.querySelector<HTMLElement>(".bm-group-toggle")!.click());
    expect(el.querySelectorAll(".bm-group .bm-item")).toHaveLength(0);
  });

  it("adds a group from the header", async () => {
    const onChange = vi.fn();
    const el = await render(createElement(BookmarksPanel, { store: { items: [], groups: [] }, currentTarget: null, onOpen: vi.fn(), onChange }));
    await act(async () => el.querySelector<HTMLElement>(".bm-add-group")!.click());
    const input = el.querySelector<HTMLInputElement>(".bm-group-new input")!;
    await type(input, " Reading ");
    await press(input, "Enter");
    expect(onChange).toHaveBeenCalledWith({ items: [], groups: ["Reading"] });
  });

  it("names bookmarks kept by note id through pathOf, and leaves out the ones whose note is gone", async () => {
    const paths: Record<string, string> = { n1: "Chess/Endgames.md" };
    const el = await render(
      createElement(BookmarksPanel, {
        store: { items: [file("n1"), file("gone")], groups: [] },
        pathOf: (id: string) => paths[id] ?? null,
        currentTarget: "n1",
        onOpen: vi.fn(),
        onChange: vi.fn(),
      })
    );
    expect([...el.querySelectorAll(".bm-item-name")].map(text)).toEqual(["Endgames"]);
    expect(text(el.querySelector(".bm-header-count"))).toBe("1");
    expect(el.querySelector(".bm-item-active")?.getAttribute("title")).toBe("Chess/Endgames.md");
  });

  it("shows the empty state, and a close button only when onClose is given", async () => {
    const empty = { items: [], groups: [] };
    let el = await render(
      createElement(BookmarksPanel, { store: empty, currentTarget: null, onOpen: vi.fn(), onChange: vi.fn(), labels: { empty: "Nothing yet" } })
    );
    expect(text(el.querySelector(".bm-empty"))).toContain("Nothing yet");
    expect(el.querySelector(".titlebar-btn")).toBeNull();

    await act(async () => root?.unmount());
    host?.remove();
    const onClose = vi.fn();
    el = await render(createElement(BookmarksPanel, { store: empty, currentTarget: null, onOpen: vi.fn(), onChange: vi.fn(), onClose }));
    await act(async () => el.querySelector<HTMLElement>(".titlebar-btn")!.click());
    expect(onClose).toHaveBeenCalled();
  });
});

describe("QuickOpen", () => {
  const entries = [note("Chess/Endgames.md"), note("Chess/Openings.md"), note("Journal.md")];

  it("loads through the host's lister, filters by name or path, and opens on Enter", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const el = await render(createElement(QuickOpen, { load: async () => entries, onSelect, onClose }));
    expect(el.querySelectorAll(".palette-item")).toHaveLength(3);

    const input = el.querySelector("input")!;
    await type(input, "chess/open");
    expect([...el.querySelectorAll(".palette-item-name")].map(text)).toEqual(["Openings.md"]);

    await press(input, "Enter");
    expect(onSelect).toHaveBeenCalledWith("Chess/Openings.md");
    expect(onClose).toHaveBeenCalled();
  });

  it("aliasesFromHeads finds aliases in the front matter heads, without reading any note", async () => {
    const adapter = new MemoryVaultAdapter({ "proj/Plan.md": "---\naliases:\n  - Roadmap\n  - Plan\n---\nbody", "C.md": "plain" });
    const readNote = vi.fn(adapter.readNote.bind(adapter));
    adapter.readNote = readNote;
    expect(aliasesFromHeads(adapter)).toBeUndefined(); // no heads listing: no aliases rather than a read per note
    const plan = (await adapter.listNotes()).find((n) => n.id === "proj/Plan.md")!;
    (adapter as VaultAdapter).frontmatterHeads = async () => [{ ref: plan, head: "---\naliases:\n  - Roadmap\n  - Plan\n---" }];
    const found = await aliasesFromHeads(adapter)!();
    expect([...found]).toEqual([["proj/Plan.md", ["Roadmap"]]]);
    expect(readNote).not.toHaveBeenCalled();

    const onSelect = vi.fn();
    const el = await render(createElement(QuickOpen, { load: () => adapter.listNotes(), loadAliases: aliasesFromHeads(adapter), onSelect, onClose: vi.fn() }));
    await type(el.querySelector("input")!, "roadmap");
    expect([...el.querySelectorAll(".palette-item-name")].map(text)).toEqual(["Plan.md"]);
  });

  it("uses the supplied empty-state label", async () => {
    const el = await render(createElement(QuickOpen, { load: async () => [], onSelect: vi.fn(), onClose: vi.fn(), labels: { empty: "No files found" } }));
    expect(text(el.querySelector(".palette-empty"))).toBe("No files found");
  });
});

describe("CommandPalette", () => {
  const hotkeys = [
    { action: "save", label: "Save now", keys: "Ctrl+S", category: "File" },
    { action: "newNote", label: "New Note", keys: "Ctrl+N", category: "File" },
    { action: "toggleSidebar", label: "Toggle Sidebar", keys: "Ctrl+B", category: "View" },
  ] as const;

  it("groups by category, formats keys for the platform, and executes the chosen action", async () => {
    const onExecute = vi.fn();
    const onRecent = vi.fn();
    const onClose = vi.fn();
    const el = await render(
      createElement(CommandPalette<(typeof hotkeys)[number]["action"]>, { hotkeys: [...hotkeys], platform: "darwin", onExecute, onRecent, onClose })
    );
    expect([...el.querySelectorAll(".cmd-category")].map(text)).toEqual(["File", "View"]);
    expect(text(el.querySelector(".cmd-keys"))).toBe("⌘S");

    const input = el.querySelector("input")!;
    await type(input, "sidebar");
    await press(input, "Enter");
    expect(onExecute).toHaveBeenCalledWith("toggleSidebar");
    expect(onRecent).toHaveBeenCalledWith("toggleSidebar");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows recent actions first when there is no query, and plugin commands from extraItems", async () => {
    const el = await render(
      createElement(CommandPalette, {
        hotkeys: [...hotkeys],
        extraItems: [{ action: "plugin:1:hello", label: "Say hello", keys: "", category: "Plugin · demo" }],
        recentActions: ["newNote"],
        platform: "web",
        onExecute: vi.fn(),
        onClose: vi.fn(),
        labels: { recent: "Gần đây" },
      })
    );
    expect(text(el.querySelector(".cmd-category-recent"))).toBe("Gần đây");
    expect(text(el.querySelector(".palette-item"))).toContain("New Note");
    expect([...el.querySelectorAll(".palette-item-name")].map(text)).toContain("Say hello");
  });
});

describe("panels over a VaultAdapter", () => {
  const vault = () =>
    new MemoryVaultAdapter({
      "A.md": "start #chess #endgame\nsee [[B]]",
      "dir/B.md": "back to [[A]] #chess",
      "C.md": "no links here",
    });

  it("BacklinksPanel lists the notes linking to a note, with line numbers when the adapter has them", async () => {
    const onNoteOpen = vi.fn();
    const el = await render(createElement(BacklinksPanel, { adapter: vault(), noteId: "A.md", onNoteOpen, onClose: vi.fn() }));
    expect(text(el.querySelector(".bl-count"))).toBe("1 link");
    expect(text(el.querySelector(".bl-file-name"))).toBe("B");
    expect(text(el.querySelector(".bl-line-num"))).toBe("L1");

    await act(async () => el.querySelector<HTMLElement>(".bl-file-header")!.click());
    expect(onNoteOpen).toHaveBeenCalledWith("dir/B.md");
  });

  it("BacklinksPanel lists unlinked mentions and links one through the host's editor", async () => {
    const adapter = new MemoryVaultAdapter({ "A.md": "", "C.md": "mentions a here, and `A` in code" });
    const edits: string[] = [];
    const editNote = vi.fn(async (id: string, transform: (text: string) => string | null) => {
      const next = transform((await adapter.readNote(id))!);
      if (next === null) return false;
      edits.push(next);
      await adapter.writeNote(id, next);
      return true;
    });
    const el = await render(createElement(BacklinksPanel, { adapter, noteId: "A.md", onNoteOpen: vi.fn(), onClose: vi.fn(), editNote }));
    const section = el.querySelector(".bl-unlinked")!;
    expect(text(section.querySelector(".bl-section span"))).toBe("Unlinked mentions");
    expect(text(section.querySelector(".bl-section .bl-count"))).toBe("1");
    expect(text(section.querySelector(".bl-snippet-text"))).toBe("mentions a here, and `A` in code");

    await act(async () => section.querySelector<HTMLElement>(".bl-link-btn")!.click());
    expect(editNote).toHaveBeenCalledWith("C.md", expect.any(Function));
    expect(edits).toEqual(["mentions [[a]] here, and `A` in code"]);
    expect(text(el.querySelector(".bl-unlinked .bl-section-empty"))).toBe("No other note names this one without a link.");
  });

  it("BacklinksPanel finds mentions by the note's aliases too and links them as [[path|alias]]", async () => {
    const adapter = new MemoryVaultAdapter({
      "proj/Plan.md": "---\naliases:\n  - Roadmap\n  - Plan B\n---\nbody",
      "C.md": "the roadmap, then Plan B, then plan",
    });
    const edits: string[] = [];
    const editNote = vi.fn(async (id: string, transform: (text: string) => string | null) => {
      const next = transform((await adapter.readNote(id))!);
      if (next === null) return false;
      edits.push(next);
      await adapter.writeNote(id, next);
      return true;
    });
    const el = await render(createElement(BacklinksPanel, { adapter, noteId: "proj/Plan.md", onNoteOpen: vi.fn(), onClose: vi.fn(), editNote }));
    const section = el.querySelector(".bl-unlinked")!;
    // "Plan B" is one mention (the longer name wins over "Plan" inside it).
    expect(text(section.querySelector(".bl-section .bl-count"))).toBe("3");
    await act(async () => section.querySelector<HTMLElement>(".bl-link-btn")!.click());
    expect(edits).toEqual(["the [[proj/Plan|roadmap]], then Plan B, then plan"]);
  });

  it("BacklinksPanel takes the note's aliases from the front matter heads, without reading the note", async () => {
    const adapter = new MemoryVaultAdapter({
      "proj/Plan.md": "---\naliases:\n  - Roadmap\n---\nbody",
      "C.md": "the roadmap",
    });
    const read: string[] = [];
    const readNote = adapter.readNote.bind(adapter);
    adapter.readNote = async (id: string) => {
      read.push(id);
      return readNote(id);
    };
    (adapter as VaultAdapter).frontmatterHeads = async () => [
      { ref: (await adapter.listNotes()).find((n) => n.id === "proj/Plan.md")!, head: "---\naliases:\n  - Roadmap\n---" },
    ];
    const el = await render(createElement(BacklinksPanel, { adapter, noteId: "proj/Plan.md", onNoteOpen: vi.fn(), onClose: vi.fn() }));
    expect(text(el.querySelector(".bl-unlinked .bl-section .bl-count"))).toBe("1");
    // The page restores its tabs without a request per note (an e2e test checks it), so the panel must not read this one.
    expect(read).not.toContain("proj/Plan.md");
  });

  it("BacklinksPanel lists linking notes by name and their lines in order", async () => {
    const adapter = new MemoryVaultAdapter({ "A.md": "", "z/Beta.md": "x" });
    adapter.backlinks = async () => [
      { ref: note("z/Beta.md"), line: 7, snippet: "seven" },
      { ref: note("Alpha.md"), line: 2, snippet: "two" },
      { ref: note("z/Beta.md"), line: 3, snippet: "three" },
    ];
    const el = await render(createElement(BacklinksPanel, { adapter, noteId: "A.md", onNoteOpen: vi.fn(), onClose: vi.fn() }));
    const list = el.querySelector(".bl-list")!;
    expect([...list.querySelectorAll(":scope > .bl-group .bl-file-name")].map(text)).toEqual(["Alpha", "Beta"]);
    expect([...list.querySelectorAll(":scope > .bl-group .bl-line-num")].map(text)).toEqual(["L2", "L3", "L7"]);
  });

  it("BacklinksPanel opens a backlink at its line, and the note alone from its header", async () => {
    const adapter = new MemoryVaultAdapter({ "A.md": "", "z/Beta.md": "x" });
    adapter.backlinks = async () => [{ ref: note("z/Beta.md"), line: 7, snippet: "seven" }];
    const onNoteOpen = vi.fn();
    const el = await render(createElement(BacklinksPanel, { adapter, noteId: "A.md", onNoteOpen, onClose: vi.fn() }));
    await act(async () => el.querySelector<HTMLElement>(".bl-list > .bl-group .bl-snippet")!.click());
    expect(onNoteOpen).toHaveBeenLastCalledWith("z/Beta.md", 7);
    await act(async () => el.querySelector<HTMLElement>(".bl-list > .bl-group .bl-file-header")!.click());
    expect(onNoteOpen.mock.lastCall).toEqual(["z/Beta.md"]);
  });

  it("OutgoingLinksPanel follows the editor text: links (unresolved dimmed) and names to link", async () => {
    const onNoteOpen = vi.fn();
    const adapter = vault();
    const editNote = vi.fn(async () => true);
    const props = { adapter, noteId: "A.md", onNoteOpen, onClose: vi.fn(), editNote };
    const el = await render(createElement(OutgoingLinksPanel, { ...props, content: "see [[B]] and [[Nowhere]], about C" }));
    await act(async () => new Promise((r) => setTimeout(r, 450))); // unlinked mentions wait for typing to pause
    const rows = Array.from(el.querySelectorAll<HTMLButtonElement>(".bl-list > .bl-file-header"));
    expect(rows.map((r) => text(r))).toEqual(["L1B", "L1Nowhere"]);
    expect(rows[1].disabled).toBe(true);
    await act(async () => rows[0].click());
    expect(onNoteOpen).toHaveBeenCalledWith("dir/B.md");
    expect(text(el.querySelector(".bl-unlinked .bl-snippet-text"))).toBe("C");

    await act(async () => el.querySelector<HTMLElement>(".bl-unlinked .bl-link-btn")!.click());
    const transform = (editNote.mock.calls[0] as unknown as [string, (t: string) => string | null])[1];
    expect(transform("see [[B]] and [[Nowhere]], about C")).toBe("see [[B]] and [[Nowhere]], about [[C]]");
  });

  it("TagPane aggregates tags across the vault and lists the notes of the chosen tag", async () => {
    const onNoteSelect = vi.fn();
    const el = await render(createElement(TagPane, { adapter: vault(), onTagClick: vi.fn(), onNoteSelect, visible: true }));
    const rows = [...el.querySelectorAll(".tag-tree-row")].map(text);
    expect(rows).toContain("#chess2");
    expect(rows).toContain("#endgame1");

    await act(async () => [...el.querySelectorAll<HTMLElement>(".tag-tree-row")].find((r) => text(r).startsWith("#chess"))!.click());
    expect([...el.querySelectorAll(".tag-file-name")].map(text).sort()).toEqual(["A", "B"]);
  });

  it("TagPane renders nothing until visible", async () => {
    const el = await render(createElement(TagPane, { adapter: vault(), onTagClick: vi.fn(), onNoteSelect: vi.fn(), visible: false }));
    expect(el.querySelector(".tag-pane")).toBeNull();
  });
});
