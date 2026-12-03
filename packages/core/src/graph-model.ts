/**
 * What the graph view draws: which nodes and links exist for a set of notes and a set of choices (the whole vault or
 * the neighbourhood of one note, with or without tags, attachments and notes that do not exist yet), and the colour
 * groups. Pure: the caller reads the notes (`graphNoteFromContent` turns one note's text into what is needed here).
 * Links resolve as everywhere else in the app (`linkResolver`), then by alias.
 */

import { linkResolver } from "./link-rename";
import { readProperties, type PropertyValue } from "./properties";
import { parseTags } from "./tag-utils";
import { splitFrontmatter } from "./frontmatter-utils";

export type GraphNodeKind = "note" | "tag" | "attachment" | "missing";

/** One note as the graph needs it. */
export interface GraphNote {
  /** Vault-relative, `/` separated. */
  path: string;
  /** File name without folders or the markdown extension. */
  name: string;
  /** Each `[[target]]` / `![[target]]` once, in order, as written (before `|`, `#heading` kept). */
  links: string[];
  /** Tags from the front matter and the body, without `#`, each once. */
  tags: string[];
  /** Other names for the note (`aliases` / `alias` property). */
  aliases: string[];
  /** When the note was created (ms since epoch), for the time-lapse; 0 when unknown. */
  ctime: number;
}

export interface GraphModelNode {
  /** A note's path, or `tag:name`, `file:name`, `missing:name`. */
  id: string;
  label: string;
  kind: GraphNodeKind;
  /** How many links touch it. */
  connections: number;
  /** When the note was created, for the time-lapse. 0 for other kinds. */
  ctime: number;
  /** A group's colour, when a group claims the node. */
  color: string | null;
}

export interface GraphModelEdge {
  source: string;
  target: string;
  /** Both ends link to each other. */
  reciprocal: boolean;
}

export interface GraphGroup {
  /** `tag:#work`, `path:Projects`, `file:plan`, or plain text matched against name and path. */
  query: string;
  /** `#rrggbb`. */
  color: string;
}

export interface GraphFilters {
  /** Only the current note and what is within `depth` links of it. */
  local: boolean;
  depth: number;
  showTags: boolean;
  showAttachments: boolean;
  /** Leave out links to notes that do not exist. */
  existingOnly: boolean;
  showOrphans: boolean;
  groups: GraphGroup[];
}

export const DEFAULT_GRAPH_FILTERS: GraphFilters = {
  local: false,
  depth: 1,
  showTags: false,
  showAttachments: false,
  existingOnly: true,
  showOrphans: true,
  groups: [],
};

/** How the graph is drawn and how its nodes push and pull. 1 is the default strength. */
export interface GraphLook {
  arrows: boolean;
  nodeSize: number;
  linkThickness: number;
  /** Labels show when zoomed in at least this far. */
  textFade: number;
  centerForce: number;
  repelForce: number;
  linkForce: number;
  /** The length a link settles at, in pixels. 0 pulls linked notes together freely. */
  linkDistance: number;
}

export const DEFAULT_GRAPH_LOOK: GraphLook = {
  arrows: true,
  nodeSize: 1,
  linkThickness: 1,
  textFade: 0.4,
  centerForce: 1,
  repelForce: 1,
  linkForce: 1,
  linkDistance: 0,
};

type NumericLook = Exclude<keyof GraphLook, "arrows">;

/** Slider range of each number setting: [min, max, step]. */
export const GRAPH_LOOK_RANGES: Record<NumericLook, readonly [number, number, number]> = {
  nodeSize: [0.5, 2.5, 0.1],
  linkThickness: [0.5, 3, 0.1],
  textFade: [0, 1.5, 0.05],
  centerForce: [0, 3, 0.1],
  repelForce: [0.2, 3, 0.1],
  linkForce: [0, 3, 0.1],
  linkDistance: [0, 300, 10],
};

export const GRAPH_MAX_DEPTH = 5;

/** Colours offered, in turn, to new groups. */
export const GRAPH_GROUP_COLORS = ["#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#cba6f7", "#fab387", "#94e2d5"];

const NOTE_EXT = /\.(md|markdown)$/i;
const LINK_REGEX = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;

function propertyList(value: PropertyValue | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(",");
  if (typeof value === "number") return [String(value)];
  return [];
}

function addOnce(list: string[], item: string) {
  if (item && !list.includes(item)) list.push(item);
}

/** One note's text, read into what the graph needs. */
export function graphNoteFromContent(path: string, content: string, ctime = 0): GraphNote {
  const links: string[] = [];
  for (const match of content.matchAll(LINK_REGEX)) addOnce(links, match[1].trim());

  const props = new Map(readProperties(content).properties.map((p) => [p.key.toLowerCase(), p.value]));
  const tags: string[] = [];
  for (const raw of propertyList(props.get("tags") ?? props.get("tag"))) {
    for (const part of raw.split(/\s+/)) addOnce(tags, part.trim().replace(/^#/, ""));
  }
  for (const tag of parseTags(splitFrontmatter(content).body)) addOnce(tags, tag.replace(/^#/, ""));

  const aliases: string[] = [];
  for (const alias of propertyList(props.get("aliases") ?? props.get("alias"))) addOnce(aliases, alias.trim());

  const name = (path.split("/").pop() ?? path).replace(NOTE_EXT, "");
  return { path, name, links, tags, aliases, ctime };
}

/**
 * Whether a vault path is left out by the "Excluded files" patterns: a folder or file path from the top of the vault
 * ("Archive", "Templates/Old.md"), or `*.ext` for every file with that ending; case-insensitive. The same rule as
 * desktop's `isExcludedPath` (file-list.ts) and the backend search (`search.rs`).
 */
export function isExcludedPath(path: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return false;
  const p = path.replace(/\\/g, "/").toLowerCase();
  return patterns.some((raw) => {
    const pattern = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    if (!pattern) return false;
    if (pattern.startsWith("*")) return pattern.length > 1 && p.endsWith(pattern.slice(1));
    const folder = pattern.replace(/\/+$/, "");
    return p === folder || p.startsWith(folder + "/");
  });
}

/** The notes the graph shows: those no "Excluded files" pattern leaves out (upstream drops them before the graph is built). */
export function withoutExcludedNotes<T extends Pick<GraphNote, "path">>(notes: T[], patterns: readonly string[]): T[] {
  return patterns.length === 0 ? notes : notes.filter((n) => !isExcludedPath(n.path, patterns));
}

/** Whether a group's query claims a note. */
export function groupMatches(query: string, note: Pick<GraphNote, "name" | "path" | "tags">): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  const [op, ...rest] = q.split(":");
  const value = rest.join(":").trim();
  if (rest.length > 0 && value) {
    if (op === "tag") {
      const tag = value.replace(/^#/, "");
      return note.tags.some((t) => {
        const lower = t.toLowerCase();
        return lower === tag || lower.startsWith(tag + "/");
      });
    }
    if (op === "path") return note.path.toLowerCase().includes(value);
    if (op === "file") return note.name.toLowerCase().includes(value);
  }
  return note.name.toLowerCase().includes(q) || note.path.toLowerCase().includes(q);
}

/**
 * The nodes and links to draw. Node ids of notes are their paths. With `filters.local` and a `currentPath` that is
 * one of the notes, only what is within `filters.depth` links of it (tags and attachments count as steps when shown);
 * otherwise the whole vault.
 */
export function buildGraphModel(
  notes: GraphNote[],
  filters: GraphFilters,
  currentPath: string | null
): { nodes: GraphModelNode[]; edges: GraphModelEdge[] } {
  const nodes = new Map<string, GraphModelNode>();
  const directed = new Map<string, { source: string; target: string }>();

  const add = (id: string, label: string, kind: GraphNodeKind, ctime = 0) => {
    if (!nodes.has(id)) nodes.set(id, { id, label, kind, connections: 0, ctime, color: null });
  };
  const link = (source: string, target: string) => {
    if (source !== target) directed.set(`${source}\0${target}`, { source, target });
  };

  const resolve = linkResolver(notes.map((n) => n.path));
  const byAlias = new Map<string, string>();
  for (const note of notes) {
    add(note.path, note.name, "note", note.ctime);
    for (const alias of note.aliases) {
      const key = alias.toLowerCase();
      if (!byAlias.has(key)) byAlias.set(key, note.path);
    }
  }

  for (const note of notes) {
    for (const target of note.links) {
      // `[[Note#Heading]]` and `[[Note^block]]` link to Note; a name that itself has # or ^ is tried whole first.
      const base = target.split(/[#^]/)[0].trim();
      if (!base) continue;
      const resolved =
        resolve(target, note.path) ??
        resolve(base, note.path) ??
        byAlias.get(target.toLowerCase()) ??
        byAlias.get(base.toLowerCase());
      if (resolved) {
        link(note.path, resolved);
        continue;
      }
      const name = base.replace(/\\/g, "/").split("/").pop() || base;
      const isFile = /\.[a-z0-9]{1,8}$/i.test(name) && !NOTE_EXT.test(name);
      if (isFile) {
        if (!filters.showAttachments) continue;
        const id = `file:${name.toLowerCase()}`;
        add(id, name, "attachment");
        link(note.path, id);
      } else {
        if (filters.existingOnly) continue;
        const id = `missing:${name.toLowerCase()}`;
        add(id, name.replace(NOTE_EXT, ""), "missing");
        link(note.path, id);
      }
    }
    if (filters.showTags) {
      for (const tag of note.tags) {
        const id = `tag:${tag.toLowerCase()}`;
        add(id, `#${tag}`, "tag");
        link(note.path, id);
      }
    }
  }

  // One line per pair of nodes, however many links run between them.
  const edges: GraphModelEdge[] = [];
  const seenPairs = new Set<string>();
  for (const { source, target } of directed.values()) {
    const pair = [source, target].sort().join("\0");
    if (seenPairs.has(pair)) continue;
    seenPairs.add(pair);
    edges.push({ source, target, reciprocal: directed.has(`${target}\0${source}`) });
  }

  // Local graph: the current note and what is within `depth` links of it.
  let keep: Set<string> | null = null;
  if (filters.local && currentPath && nodes.get(currentPath)?.kind === "note") {
    const near = new Map<string, string[]>();
    const join = (from: string, to: string) => {
      const list = near.get(from);
      if (list) list.push(to);
      else near.set(from, [to]);
    };
    for (const e of edges) {
      join(e.source, e.target);
      join(e.target, e.source);
    }
    keep = new Set([currentPath]);
    let frontier = [currentPath];
    for (let step = 0; step < Math.max(1, filters.depth) && frontier.length > 0; step++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const other of near.get(id) ?? []) {
          if (keep.has(other)) continue;
          keep.add(other);
          next.push(other);
        }
      }
      frontier = next;
    }
  }

  const inside = keep;
  const keptEdges = inside ? edges.filter((e) => inside.has(e.source) && inside.has(e.target)) : edges;
  for (const e of keptEdges) {
    nodes.get(e.source)!.connections++;
    nodes.get(e.target)!.connections++;
  }

  const byPath = new Map(notes.map((n) => [n.path, n]));
  const out: GraphModelNode[] = [];
  for (const node of nodes.values()) {
    if (inside && !inside.has(node.id)) continue;
    // In the local graph the current note stays even with no links at all.
    const isCurrent = inside !== null && node.id === currentPath;
    if (!filters.showOrphans && node.connections === 0 && !isCurrent) continue;
    if (node.kind === "note") {
      const note = byPath.get(node.id);
      const group = note ? filters.groups.find((g) => groupMatches(g.query, note)) : undefined;
      node.color = group ? group.color : null;
    }
    out.push(node);
  }
  const ids = new Set(out.map((n) => n.id));
  return { nodes: out, edges: keptEdges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}

/** Filters kept between sessions: everything but whether the graph is local, which is chosen each time it opens. */
export type GraphSavedFilters = Omit<GraphFilters, "local">;

export interface GraphSettings {
  filters: GraphSavedFilters;
  look: GraphLook;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Saved graph settings (`{ filters, look }`), whatever was stored: anything missing or invalid takes its default. */
export function readGraphSettings(raw: unknown): GraphSettings {
  const saved = record(raw);
  const f = record(saved.filters);
  const l = record(saved.look);
  const d = DEFAULT_GRAPH_FILTERS;
  const groups: GraphGroup[] = [];
  if (Array.isArray(f.groups)) {
    for (const g of f.groups) {
      const { query, color } = record(g);
      if (typeof query === "string" && typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) {
        groups.push({ query, color: color.toLowerCase() });
      }
    }
  }
  const look = { arrows: bool(l.arrows, DEFAULT_GRAPH_LOOK.arrows) } as GraphLook;
  for (const key of Object.keys(GRAPH_LOOK_RANGES) as NumericLook[]) {
    const [min, max] = GRAPH_LOOK_RANGES[key];
    look[key] = num(l[key], DEFAULT_GRAPH_LOOK[key], min, max);
  }
  return {
    filters: {
      depth: Math.round(num(f.depth, d.depth, 1, GRAPH_MAX_DEPTH)),
      showTags: bool(f.showTags, d.showTags),
      showAttachments: bool(f.showAttachments, d.showAttachments),
      existingOnly: bool(f.existingOnly, d.existingOnly),
      showOrphans: bool(f.showOrphans, d.showOrphans),
      groups,
    },
    look,
  };
}
