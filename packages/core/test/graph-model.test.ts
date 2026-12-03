import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRAPH_FILTERS,
  DEFAULT_GRAPH_LOOK,
  buildGraphModel,
  graphNoteFromContent,
  groupMatches,
  isExcludedPath,
  readGraphSettings,
  withoutExcludedNotes,
  type GraphFilters,
} from "../src/graph-model";

const notes = [
  graphNoteFromContent("Hub.md", "[[A]] [[B|bee]] ![[photo.png]] [[Ghost]] #work", 30),
  graphNoteFromContent("A.md", "---\ntags: [work/deep]\n---\n[[Hub#Top]] [[C]]", 10),
  graphNoteFromContent("B.md", "", 20),
  graphNoteFromContent("C.md", "[[Roadmap]]", 40),
  graphNoteFromContent("Projects/Plan.md", "---\naliases: [Roadmap]\n---\nbody", 50),
  graphNoteFromContent("Lonely.md", "", 60),
];
const { local: _local, ...SAVED_DEFAULTS } = DEFAULT_GRAPH_FILTERS;
const filters = (over: Partial<GraphFilters> = {}): GraphFilters => ({ ...DEFAULT_GRAPH_FILTERS, ...over });
const labels = (m: { nodes: { label: string }[] }) => m.nodes.map((n) => n.label).sort();

describe("graphNoteFromContent", () => {
  it("reads link targets, tags from the front matter and the body, aliases and the creation time", () => {
    const note = graphNoteFromContent(
      "Dir/Note.md",
      "---\ntags: [one, \"#two\"]\naliases: Other, Third\n---\nSee [[X#H|x]] and ![[pic.png]] and [[X#H]] #three #one",
      7
    );
    expect(note.name).toBe("Note");
    expect(note.links).toEqual(["X#H", "pic.png"]);
    expect(note.tags).toEqual(["one", "two", "three"]);
    expect(note.aliases).toEqual(["Other", "Third"]);
    expect(note.ctime).toBe(7);
  });
});

describe("buildGraphModel", () => {
  it("links notes by name, heading and alias, one line per pair", () => {
    const model = buildGraphModel(notes, filters(), null);
    expect(labels(model)).toEqual(["A", "B", "C", "Hub", "Lonely", "Plan"]);
    expect(model.edges).toHaveLength(4);
    const hubA = model.edges.find((e) => [e.source, e.target].sort().join() === "A.md,Hub.md");
    expect(hubA?.reciprocal).toBe(true);
    // C links to Plan through its alias.
    expect(model.edges.some((e) => e.source === "C.md" && e.target === "Projects/Plan.md")).toBe(true);
    expect(model.nodes.find((n) => n.label === "Hub")?.connections).toBe(2);
    expect(model.nodes.find((n) => n.label === "Hub")?.ctime).toBe(30);
  });

  it("can leave out notes with no links", () => {
    expect(labels(buildGraphModel(notes, filters({ showOrphans: false }), null))).toEqual(["A", "B", "C", "Hub", "Plan"]);
  });

  it("shows notes that do not exist, attachments and tags when asked", () => {
    const model = buildGraphModel(notes, filters({ existingOnly: false, showAttachments: true, showTags: true }), null);
    const kinds = Object.fromEntries(model.nodes.map((n) => [n.label, n.kind]));
    expect(kinds["Ghost"]).toBe("missing");
    expect(kinds["photo.png"]).toBe("attachment");
    expect(kinds["#work"]).toBe("tag");
    expect(kinds["#work/deep"]).toBe("tag");
    expect(model.edges.some((e) => e.source === "Hub.md" && e.target === "tag:work")).toBe(true);
  });

  it("limits a local graph to what is near the current note", () => {
    expect(labels(buildGraphModel(notes, filters({ local: true, depth: 1 }), "Hub.md"))).toEqual(["A", "B", "Hub"]);
    expect(labels(buildGraphModel(notes, filters({ local: true, depth: 2 }), "Hub.md"))).toEqual(["A", "B", "C", "Hub"]);
    expect(labels(buildGraphModel(notes, filters({ local: true, depth: 3 }), "Hub.md"))).toEqual([
      "A",
      "B",
      "C",
      "Hub",
      "Plan",
    ]);
  });

  it("keeps the current note in its local graph even with no links", () => {
    expect(labels(buildGraphModel(notes, filters({ local: true, showOrphans: false }), "Lonely.md"))).toEqual(["Lonely"]);
  });

  it("falls back to the whole vault when there is no current note, or it is not a note", () => {
    expect(buildGraphModel(notes, filters({ local: true }), null).nodes).toHaveLength(6);
    expect(buildGraphModel(notes, filters({ local: true }), "Board.canvas").nodes).toHaveLength(6);
  });

  it("colours a note with the first group that claims it", () => {
    const model = buildGraphModel(
      notes,
      filters({
        groups: [
          { query: "tag:#work", color: "#ff0000" },
          { query: "path:Projects", color: "#00ff00" },
          { query: "hub", color: "#0000ff" },
        ],
      }),
      null
    );
    const colour = Object.fromEntries(model.nodes.map((n) => [n.label, n.color]));
    expect(colour).toEqual({ Hub: "#ff0000", A: "#ff0000", B: null, C: null, Plan: "#00ff00", Lonely: null });
  });
});

describe("groupMatches", () => {
  const n = { name: "Weekly Plan", path: "Projects/Weekly Plan.md", tags: ["work/meetings", "Idea"] };
  it("reads tag:, path:, file: and plain text", () => {
    expect(groupMatches("tag:#work", n)).toBe(true);
    expect(groupMatches("tag:meetings", n)).toBe(false);
    expect(groupMatches("tag:#idea", n)).toBe(true);
    expect(groupMatches("path:projects/", n)).toBe(true);
    expect(groupMatches("file:weekly", n)).toBe(true);
    expect(groupMatches("file:projects", n)).toBe(false);
    expect(groupMatches("plan", n)).toBe(true);
    expect(groupMatches("", n)).toBe(false);
    expect(groupMatches("tag:", n)).toBe(false);
  });
});

describe("readGraphSettings", () => {
  it("gives the defaults for nothing saved or something unreadable", () => {
    for (const raw of [undefined, null, "x", 3, [], {}]) {
      const s = readGraphSettings(raw);
      expect(s.look).toEqual(DEFAULT_GRAPH_LOOK);
      expect(s.filters).toEqual(SAVED_DEFAULTS);
    }
  });

  it("keeps valid values, clamps numbers to their range and drops bad groups", () => {
    const s = readGraphSettings({
      filters: {
        local: true,
        depth: 9,
        showTags: true,
        showOrphans: "no",
        groups: [{ query: "tag:#a", color: "#AABBCC" }, { query: 1, color: "#000000" }, { query: "b", color: "red" }],
      },
      look: { arrows: false, nodeSize: 10, linkDistance: -5, repelForce: Number.NaN, textFade: 0.8 },
    });
    expect(s.filters.depth).toBe(5);
    expect(s.filters.showTags).toBe(true);
    expect(s.filters.showOrphans).toBe(DEFAULT_GRAPH_FILTERS.showOrphans);
    expect(s.filters.groups).toEqual([{ query: "tag:#a", color: "#aabbcc" }]);
    // Whether the graph is local is chosen each time it opens, never saved.
    expect("local" in s.filters).toBe(false);
    expect(s.look.arrows).toBe(false);
    expect(s.look.nodeSize).toBe(2.5);
    expect(s.look.linkDistance).toBe(0);
    expect(s.look.repelForce).toBe(DEFAULT_GRAPH_LOOK.repelForce);
    expect(s.look.textFade).toBe(0.8);
  });
});

describe("excluded files", () => {
  it("matches folders, files and *.ext from the top of the vault, case-insensitively, like desktop's rule", () => {
    const patterns = ["Archive", "Templates/Old.md", "*.tmp", "/Leading/", "Drafts\\Sub"];
    expect(isExcludedPath("Archive/2024/Note.md", patterns)).toBe(true);
    expect(isExcludedPath("archive", patterns)).toBe(true);
    expect(isExcludedPath("Archived/Note.md", patterns)).toBe(false);
    expect(isExcludedPath("Templates/old.md", patterns)).toBe(true);
    expect(isExcludedPath("Templates/Older.md", patterns)).toBe(false);
    expect(isExcludedPath("a/b/c.TMP", patterns)).toBe(true);
    expect(isExcludedPath("Leading/x.md", patterns)).toBe(true);
    expect(isExcludedPath("Drafts/Sub/x.md", patterns)).toBe(true);
    expect(isExcludedPath("Hub.md", [])).toBe(false);
    expect(isExcludedPath("Hub.md", ["*", "", "  "])).toBe(false);
  });

  it("leaves excluded notes out of the graph, so links to them count as missing", () => {
    const kept = withoutExcludedNotes(notes, ["Projects", "*.MD.bak", "lonely.md"]);
    expect(kept.map((n) => n.path)).toEqual(["Hub.md", "A.md", "B.md", "C.md"]);
    expect(withoutExcludedNotes(notes, [])).toBe(notes);
    const model = buildGraphModel(kept, filters({ existingOnly: false }), null);
    expect(labels(model)).toEqual(["A", "B", "C", "Ghost", "Hub", "Roadmap"]);
  });
});
