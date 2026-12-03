/**
 * Bookmarks: notes, folders, searches and headings kept close at hand, and the groups they are sorted into.
 *
 * A bookmark's target is a key the app gives it: the desktop app uses full paths (stored in the vault's
 * `.noteriv/bookmarks.json` as paths from the top of the vault), the web app note ids (stored in the vault's
 * settings). A heading is `key#Heading text`; a search is the query itself.
 */

import { fromVaultRelative, isAbsolutePath, toVaultRelative } from "./vault-paths";

export type BookmarkKind = "file" | "folder" | "search" | "heading";

export interface Bookmark {
  kind: BookmarkKind;
  /** What it points at: a key (path or id) for a file or folder, the query for a search, `key#Heading text` for a heading. */
  target: string;
  /** The group it is filed under, or none for the top of the list. */
  group?: string;
}

export interface BookmarkStore {
  items: Bookmark[];
  /** Group names in the order they are shown. A group can be empty. */
  groups: string[];
}

export const EMPTY_BOOKMARKS: BookmarkStore = { items: [], groups: [] };

const KINDS: BookmarkKind[] = ["file", "folder", "search", "heading"];

/** Where a bookmark's key ends: a heading bookmark is `key#Heading text`. */
function splitTarget(bookmark: Bookmark): { path: string; rest: string } {
  if (bookmark.kind !== "heading") return { path: bookmark.target, rest: "" };
  const hash = bookmark.target.indexOf("#");
  return hash === -1
    ? { path: bookmark.target, rest: "" }
    : { path: bookmark.target.slice(0, hash), rest: bookmark.target.slice(hash) };
}

/** The note or folder a bookmark is on (its key), or null for a search. */
export function bookmarkKey(bookmark: Bookmark): string | null {
  return bookmark.kind === "search" ? null : splitTarget(bookmark).path;
}

/**
 * A store from stored data, whatever its age: `{ items, groups }`, or a plain list of keys (the older form, each a
 * note bookmark). Anything else gives an empty store. With `vaultPath`, paths from the top of the vault become full
 * paths; a full path, from a file written before paths were stored that way, is kept as it is.
 */
export function readBookmarkStore(raw: unknown, vaultPath?: string): BookmarkStore {
  if (Array.isArray(raw)) raw = { items: raw.map((target) => ({ kind: "file", target })) };
  if (!raw || typeof raw !== "object") return { items: [], groups: [] };
  const data = raw as { items?: unknown; groups?: unknown };
  const groups: string[] = Array.isArray(data.groups)
    ? data.groups.filter((g: unknown): g is string => typeof g === "string" && g.trim() !== "")
    : [];
  const items: Bookmark[] = [];
  for (const item of Array.isArray(data.items) ? data.items : []) {
    if (!item || typeof item.target !== "string" || !item.target || !KINDS.includes(item.kind)) continue;
    const bookmark: Bookmark = { kind: item.kind, target: item.target };
    if (vaultPath && bookmark.kind !== "search") {
      const { path, rest } = splitTarget(bookmark);
      if (!isAbsolutePath(path)) {
        const full = fromVaultRelative(path, vaultPath);
        // A path that points out of the vault is not a bookmark in it.
        if (!full) continue;
        bookmark.target = full + rest;
      }
    }
    if (typeof item.group === "string" && item.group) {
      bookmark.group = item.group;
      if (!groups.includes(item.group)) groups.push(item.group);
    }
    if (!items.some((b) => sameBookmark(b, bookmark))) items.push(bookmark);
  }
  return { items, groups: [...new Set(groups)] };
}

/** Read the vault's bookmarks file. Anything unreadable gives an empty store. */
export function parseBookmarks(text: string | null | undefined, vaultPath?: string): BookmarkStore {
  if (!text) return { items: [], groups: [] };
  try {
    return readBookmarkStore(JSON.parse(text), vaultPath);
  } catch {
    return { items: [], groups: [] };
  }
}

/** The bookmarks file's text. With `vaultPath`, paths inside the vault are written from its top. */
export function serializeBookmarks(store: BookmarkStore, vaultPath?: string): string {
  if (!vaultPath) return JSON.stringify(store, null, 2);
  const items = store.items.map((bookmark) => {
    if (bookmark.kind === "search") return bookmark;
    const { path, rest } = splitTarget(bookmark);
    const relative = toVaultRelative(path, vaultPath);
    return relative === null ? bookmark : { ...bookmark, target: relative + rest };
  });
  return JSON.stringify({ items, groups: store.groups }, null, 2);
}

/**
 * The store from a vault's settings, where `stored` is the `{ items, groups }` object and `list` the older plain list
 * of bookmarked notes, which is still written for apps that only know it. When both are there the list says which
 * notes are bookmarked, since such an app may have changed it since: notes gone from it are dropped, new ones added at
 * the end.
 */
export function bookmarksFromSettings(stored: unknown, list: unknown): BookmarkStore {
  const store = readBookmarkStore(stored);
  if (!Array.isArray(list)) return store;
  const keys = [...new Set(list.filter((k): k is string => typeof k === "string" && k !== ""))];
  if (stored === undefined || stored === null) return readBookmarkStore(keys);
  const items = store.items.filter((b) => b.kind !== "file" || keys.includes(b.target));
  for (const key of keys) {
    if (!items.some((b) => b.kind === "file" && b.target === key)) items.push({ kind: "file", target: key });
  }
  return { ...store, items };
}

/** What a vault's settings hold for `store`: the whole store, and the older plain list of bookmarked notes. */
export function bookmarkSettings(store: BookmarkStore): { bookmarks: string[]; bookmarkStore: BookmarkStore } {
  return {
    bookmarks: store.items.filter((b) => b.kind === "file").map((b) => b.target),
    bookmarkStore: { items: store.items, groups: store.groups },
  };
}

function sameBookmark(a: Bookmark, b: Bookmark): boolean {
  return a.kind === b.kind && a.target === b.target;
}

export function hasBookmark(store: BookmarkStore, kind: BookmarkKind, target: string): boolean {
  return store.items.some((b) => b.kind === kind && b.target === target);
}

/** Add a bookmark, or remove it if it is already there. */
export function toggleBookmarkItem(store: BookmarkStore, kind: BookmarkKind, target: string): BookmarkStore {
  if (!target) return store;
  return hasBookmark(store, kind, target)
    ? { ...store, items: store.items.filter((b) => !(b.kind === kind && b.target === target)) }
    : { ...store, items: [...store.items, { kind, target }] };
}

export function removeBookmark(store: BookmarkStore, bookmark: Bookmark): BookmarkStore {
  return { ...store, items: store.items.filter((b) => !sameBookmark(b, bookmark)) };
}

/** File a bookmark under a group, or back at the top with no group. */
export function moveBookmark(store: BookmarkStore, bookmark: Bookmark, group: string | null): BookmarkStore {
  const name = group?.trim() || null;
  return {
    groups: name && !store.groups.includes(name) ? [...store.groups, name] : store.groups,
    items: store.items.map((b) => {
      if (!sameBookmark(b, bookmark)) return b;
      const moved: Bookmark = { kind: b.kind, target: b.target };
      if (name) moved.group = name;
      return moved;
    }),
  };
}

export function addGroup(store: BookmarkStore, name: string): BookmarkStore {
  const group = name.trim();
  if (!group || store.groups.includes(group)) return store;
  return { ...store, groups: [...store.groups, group] };
}

/** Remove a group. Its bookmarks are kept and go back to the top of the list. */
export function removeGroup(store: BookmarkStore, name: string): BookmarkStore {
  return {
    groups: store.groups.filter((g) => g !== name),
    items: store.items.map((b) => (b.group === name ? { kind: b.kind, target: b.target } : b)),
  };
}

/** Keep bookmarks pointing at a file or folder that was renamed or moved. */
export function renameBookmarkPaths(store: BookmarkStore, oldPath: string, newPath: string): BookmarkStore {
  const moved = (path: string): string => {
    if (path === oldPath) return newPath;
    if (path.startsWith(oldPath + "/") || path.startsWith(oldPath + "\\")) return newPath + path.slice(oldPath.length);
    return path;
  };
  let changed = false;
  const items = store.items.map((b) => {
    if (b.kind === "search") return b;
    const { path, rest } = splitTarget(b);
    const next = moved(path);
    if (next === path) return b;
    changed = true;
    return { ...b, target: next + rest };
  });
  return changed ? { ...store, items } : store;
}

/** The bookmarks left after a file or folder is deleted: the ones on it, or on anything inside it, go. */
export function removeBookmarkPaths(store: BookmarkStore, deletedPath: string): BookmarkStore {
  const gone = (path: string) =>
    path === deletedPath || path.startsWith(deletedPath + "/") || path.startsWith(deletedPath + "\\");
  const items = store.items.filter((b) => b.kind === "search" || !gone(splitTarget(b).path));
  return items.length === store.items.length ? store : { ...store, items };
}

/** The bookmarks as the panel shows them: ungrouped first, then each group in order. */
export function groupedBookmarks(store: BookmarkStore): { group: string | null; items: Bookmark[] }[] {
  const sections: { group: string | null; items: Bookmark[] }[] = [
    { group: null, items: store.items.filter((b) => !b.group || !store.groups.includes(b.group)) },
  ];
  for (const group of store.groups) {
    sections.push({ group, items: store.items.filter((b) => b.group === group) });
  }
  return sections;
}

/**
 * What a bookmark is called in the list, and the smaller line under it (a note's folder, a heading's note; empty for
 * a folder or a search, which the list marks by kind). `pathOf` turns a key that is not a path (the web app's note
 * ids) into the path inside the vault; when it gives null the thing is gone, and so is the label.
 */
export function bookmarkLabel(
  bookmark: Bookmark,
  vaultPath: string,
  pathOf?: (key: string) => string | null
): { name: string; detail: string } | null {
  if (bookmark.kind === "search") return { name: bookmark.target, detail: "" };
  const { path: key, rest } = splitTarget(bookmark);
  const path = pathOf ? pathOf(key) : key;
  if (path === null) return null;
  const relative = vaultPath && path.startsWith(vaultPath) ? path.slice(vaultPath.length).replace(/^[\\/]/, "") : path;
  const parts = relative.replace(/\\/g, "/").split("/");
  const fileName = (parts.pop() || relative).replace(/\.(md|markdown)$/i, "");
  if (bookmark.kind === "heading") return { name: rest.slice(1) || fileName, detail: rest ? fileName : "" };
  return { name: fileName, detail: bookmark.kind === "folder" ? "" : parts.join("/") };
}
