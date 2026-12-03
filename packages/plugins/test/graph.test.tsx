import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SettingsApi, VaultApi } from "@noteriv/plugin-api";
import { GraphView, type GraphLabels } from "../src/graph/GraphView";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));

const LABELS: GraphLabels = {
  filter: "Filter",
  close: "Close",
  zoomIn: "+",
  zoomOut: "-",
  building: "Building",
  notes: "notes",
  connections: "connections",
  connectionCount: (n) => `${n}`,
  oneWay: "one-way",
  reciprocal: "reciprocal",
  legend: "legend",
  allNotes: "All notes",
  thisNote: "This note",
  noNote: "Open a note first",
  depth: "Depth",
  colorByFolder: "Color by folder",
  rootFolder: "(root)",
  settings: "Graph settings",
  restoreDefaults: "Restore defaults",
  filtersTitle: "Filters",
  showTags: "Tags",
  showAttachments: "Attachments",
  existingOnly: "Existing notes only",
  showOrphans: "Notes with no links",
  groupsTitle: "Groups",
  groupColor: "Group color",
  groupQuery: "Group query",
  groupPlaceholder: "tag:#work",
  removeGroup: "Remove group",
  newGroup: "New group",
  displayTitle: "Display",
  arrows: "Arrows",
  nodeSize: "Node size",
  linkThickness: "Link thickness",
  textFade: "Text fade",
  playTimelapse: "Play time-lapse",
  playing: "Playing...",
  forcesTitle: "Forces",
  centerForce: "Center force",
  repelForce: "Repel force",
  linkForce: "Link force",
  linkDistance: "Link distance",
};

// A → B → C → D, and E alone (its only link is to a note that does not exist), in two folders.
const FILES: Record<string, string> = {
  "A.md": "[[B]] #work",
  "Work/B.md": "[[C#Plan]]",
  "Work/C.md": "[[D]]",
  "D.md": "",
  "E.md": "[[Ghost]]",
};

function fakeVault(): VaultApi {
  return {
    list: async (dir?: string) => {
      const prefix = dir ? `${dir}/` : "";
      const entries = new Map<string, boolean>();
      for (const p of Object.keys(FILES).filter((p) => p.startsWith(prefix))) {
        const rest = p.slice(prefix.length);
        const slash = rest.indexOf("/");
        entries.set(prefix + (slash < 0 ? rest : rest.slice(0, slash)), slash >= 0);
      }
      return [...entries].map(([path, isDir]) => ({ path, name: path.split("/").pop()!, isDir }));
    },
    read: async (path: string) => FILES[path] ?? null,
  } as unknown as VaultApi;
}

async function mount(props: { currentPath: string | null; local?: boolean; settings?: SettingsApi }) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(GraphView, { vault: fakeVault(), labels: LABELS, onClose: () => {}, onNoteSelect: () => {}, ...props }));
  });
  await wait(20);
  const stats = () => [...host.querySelectorAll(".graph-stat-value")].map((e) => e.textContent);
  const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>(".graph-scope-btn")].find((b) => b.textContent === name)!;
  const setting = (key: string) => host.querySelector<HTMLInputElement>(`.graph-settings [data-setting="${key}"]`)!;
  const openSettings = () => act(async () => host.querySelector<HTMLButtonElement>(".graph-settings-btn")!.click());
  return { host, root, stats, button, setting, openSettings };
}

function fakeSettings(saved: Record<string, unknown> = {}) {
  return { load: vi.fn(async () => saved), save: vi.fn(async (_data: Record<string, unknown>) => {}) };
}

describe("graph view: local graph", () => {
  it("opens on the open note's links when asked, and the depth widens it", async () => {
    const { host, stats, root } = await mount({ currentPath: "Work/B.md", local: true });
    // B, with A and C (links in either direction; a link to a heading counts).
    expect(stats()).toEqual(["3", "2"]);
    const select = host.querySelector<HTMLSelectElement>(".graph-depth select")!;
    await act(async () => {
      select.value = "2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(stats()).toEqual(["4", "3"]);
    act(() => root.unmount());
  });

  it("switches between all notes and this note; This note is off without an open note", async () => {
    const one = await mount({ currentPath: "D.md" });
    expect(one.stats()).toEqual(["5", "3"]);
    await act(async () => one.button("This note").click());
    expect(one.stats()).toEqual(["2", "1"]);
    await act(async () => one.button("All notes").click());
    expect(one.stats()).toEqual(["5", "3"]);
    act(() => one.root.unmount());

    const none = await mount({ currentPath: null, local: true });
    expect(none.button("This note").getAttribute("aria-disabled")).toBe("true");
    expect(none.stats()).toEqual(["5", "3"]);
    act(() => none.root.unmount());

    // A file that is not a note of the graph (a canvas): the whole vault, and This note off.
    const canvas = await mount({ currentPath: "Board.canvas", local: true });
    expect(canvas.button("This note").getAttribute("aria-disabled")).toBe("true");
    expect(canvas.stats()).toEqual(["5", "3"]);
    await act(async () => canvas.button("This note").click());
    expect(canvas.stats()).toEqual(["5", "3"]);
    act(() => canvas.root.unmount());
  });

  it("lists the folders with their colours when colouring by folder", async () => {
    const { host, root } = await mount({ currentPath: null });
    const toggle = host.querySelector<HTMLInputElement>(".graph-color-toggle input")!;
    await act(async () => toggle.click());
    expect([...host.querySelectorAll(".graph-folder-legend li")].map((li) => li.textContent)).toEqual(["(root)", "Work"]);
    act(() => root.unmount());
  });
});

describe("graph view: settings", () => {
  const toggle = (input: HTMLInputElement) => act(async () => input.click());

  it("shows tags and notes that do not exist when asked, and keeps the choice in the plugin's settings", async () => {
    const settings = fakeSettings();
    const view = await mount({ currentPath: null, settings });
    expect(view.stats()).toEqual(["5", "3"]);
    await view.openSettings();
    // A's tag: one more link (the tag is not counted as a note).
    await toggle(view.setting("showTags"));
    expect(view.stats()).toEqual(["5", "4"]);
    // E's link to Ghost.
    await toggle(view.setting("existingOnly"));
    expect(view.stats()).toEqual(["5", "5"]);
    await wait(350);
    const saved = settings.save.mock.calls.at(-1)![0] as { filters: Record<string, unknown> };
    expect(saved.filters).toMatchObject({ showTags: true, existingOnly: false });
    expect("local" in saved.filters).toBe(false);
    act(() => view.root.unmount());
  });

  it("opens with the saved settings, and does not save them back unchanged", async () => {
    const settings = fakeSettings({ filters: { showTags: true, showOrphans: false }, look: { arrows: false } });
    const view = await mount({ currentPath: null, settings });
    // E has no links once Ghost is left out: hidden with the notes that have none.
    expect(view.stats()).toEqual(["4", "4"]);
    await view.openSettings();
    expect(view.setting("arrows").checked).toBe(false);
    await wait(350);
    expect(settings.save).not.toHaveBeenCalled();
    act(() => view.root.unmount());
  });

  it("adds and removes colour groups, and restores the defaults", async () => {
    const settings = fakeSettings();
    const view = await mount({ currentPath: null, settings });
    await view.openSettings();
    await act(async () => view.host.querySelector<HTMLButtonElement>(".graph-group-add")!.click());
    await act(async () => view.host.querySelector<HTMLButtonElement>(".graph-group-add")!.click());
    const colours = [...view.host.querySelectorAll<HTMLInputElement>(".graph-group input[type=color]")].map((i) => i.value);
    expect(colours).toHaveLength(2);
    expect(colours[0]).not.toBe(colours[1]);
    await act(async () => view.host.querySelector<HTMLButtonElement>(".graph-group-remove")!.click());
    expect(view.host.querySelectorAll(".graph-group")).toHaveLength(1);
    await toggle(view.setting("showTags"));
    expect(view.stats()).toEqual(["5", "4"]);
    await act(async () => view.host.querySelector<HTMLButtonElement>(".graph-settings-reset")!.click());
    expect(view.host.querySelectorAll(".graph-group")).toHaveLength(0);
    expect(view.stats()).toEqual(["5", "3"]);
    act(() => view.root.unmount());
  });

  it("plays the time-lapse", async () => {
    const view = await mount({ currentPath: null });
    await view.openSettings();
    const play = view.host.querySelector<HTMLButtonElement>(".graph-timelapse")!;
    expect(play.textContent).toBe("Play time-lapse");
    await act(async () => play.click());
    expect(play.textContent).toBe("Playing...");
    expect(play.disabled).toBe(true);
    act(() => view.root.unmount());
  });
});
