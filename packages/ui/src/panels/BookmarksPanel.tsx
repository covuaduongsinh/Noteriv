"use client";

import { useRef, useState } from "react";
import {
  addGroup,
  bookmarkKey,
  bookmarkLabel,
  groupedBookmarks,
  moveBookmark,
  removeBookmark,
  removeGroup,
  type Bookmark,
  type BookmarkStore,
} from "@noteriv/core/bookmark-store";
import { t } from "../i18n";
import { useLocale } from "../i18n/react";

/** Visible text. Defaults come from the i18n catalog; an app overrides what it words differently (how to bookmark). */
export interface BookmarksLabels {
  title: string;
  empty: string;
  hint: string;
  close: string;
  remove: string;
}

const defaultLabels = (): BookmarksLabels => ({
  title: t("panels.bookmarks.title"),
  empty: t("panels.bookmarks.empty"),
  hint: t("panels.bookmarks.hint"),
  close: t("panels.bookmarks.close"),
  remove: t("panels.bookmarks.remove"),
});

export interface BookmarksPanelProps {
  store: BookmarkStore;
  /** The vault's folder, when bookmarks are kept by full path (desktop): names are shown from inside it. */
  vaultPath?: string;
  /**
   * The path inside the vault of a bookmark's key, when keys are not paths (the web app's note ids). A bookmark whose
   * key gives null is not shown (its note is gone).
   */
  pathOf?: (key: string) => string | null;
  /** The open note's key: its bookmark is highlighted. */
  currentTarget: string | null;
  /** Open what a bookmark points at. */
  onOpen: (bookmark: Bookmark) => void;
  /** The store after a bookmark or group was added, moved or removed in the panel. */
  onChange: (store: BookmarkStore) => void;
  /** Shows a close button when given. */
  onClose?: () => void;
  labels?: Partial<BookmarksLabels>;
}

const ICONS: Record<Bookmark["kind"], string> = {
  file: "M8 2l1.8 3.6L14 6.3l-3 2.9.7 4.1L8 11.4l-3.7 1.9.7-4.1-3-2.9 4.2-.7L8 2z",
  folder: "M2 4.5A1.5 1.5 0 013.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0114 6v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5v-7z",
  search: "M7 2.5a4.5 4.5 0 103 7.9l3.3 3.3M7 2.5a4.5 4.5 0 014.5 4.5",
  heading: "M4 3v10M12 3v10M4 8h8",
};

export default function BookmarksPanel({ store, vaultPath, pathOf, currentTarget, onOpen, onChange, onClose, labels }: BookmarksPanelProps) {
  useLocale();
  const text = { ...defaultLabels(), ...labels };
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState(false);
  const cancelledRef = useRef(false);
  const [newGroup, setNewGroup] = useState("");

  // Bookmarks whose note is gone are left out (and kept in the store, in case it comes back).
  const sections = groupedBookmarks(store).map((section) => ({
    group: section.group,
    items: section.items.flatMap((bookmark) => {
      const label = bookmarkLabel(bookmark, vaultPath ?? "", pathOf);
      return label ? [{ bookmark, label }] : [];
    }),
  }));
  const shown = sections.reduce((sum, s) => sum + s.items.length, 0);

  const toggleSection = (group: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const submitGroup = () => {
    // Escape has already closed the box by the time it loses the cursor.
    if (!naming || cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    onChange(addGroup(store, newGroup));
    setNewGroup("");
    setNaming(false);
  };

  const kindLabel = (kind: Bookmark["kind"]) =>
    kind === "folder" ? t("panels.bookmarks.kindFolder") : kind === "search" ? t("panels.bookmarks.kindSearch") : "";

  const renderItem = ({ bookmark, label }: { bookmark: Bookmark; label: { name: string; detail: string } }) => {
    const isActive = bookmark.kind === "file" && currentTarget === bookmark.target;
    const detail = label.detail || kindLabel(bookmark.kind);
    const key = bookmarkKey(bookmark);
    return (
      <div
        key={`${bookmark.kind}:${bookmark.target}`}
        className={`bm-item ${isActive ? "bm-item-active" : ""}`}
        onClick={() => onOpen(bookmark)}
        title={key === null ? bookmark.target : ((pathOf ? pathOf(key) : key) ?? key)}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="bm-star" aria-hidden="true">
          <path
            d={ICONS[bookmark.kind]}
            stroke="currentColor"
            strokeWidth="1.2"
            fill={bookmark.kind === "file" ? "currentColor" : "none"}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        <div className="bm-item-info">
          <span className="bm-item-name">{label.name}</span>
          {detail && <span className="bm-item-path">{detail}</span>}
        </div>
        {store.groups.length > 0 && (
          <select
            className="bm-group-select"
            value={bookmark.group && store.groups.includes(bookmark.group) ? bookmark.group : ""}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChange(moveBookmark(store, bookmark, e.target.value || null))}
            aria-label={t("panels.bookmarks.moveToGroup")}
            title={t("panels.bookmarks.moveToGroup")}
          >
            <option value="">{t("panels.bookmarks.noGroup")}</option>
            {store.groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}
        <button
          className="bm-remove-btn"
          onClick={(e) => {
            e.stopPropagation();
            onChange(removeBookmark(store, bookmark));
          }}
          title={text.remove}
          aria-label={text.remove}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    );
  };

  return (
    <div className="bm-panel">
      <div className="bm-header">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="bm-header-icon" aria-hidden="true">
          <path d={ICONS.file} stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinejoin="round" />
        </svg>
        <span className="bm-header-label">{text.title}</span>
        <span className="bm-header-count">{shown}</span>
        <button
          className="bm-add-group"
          onClick={() => setNaming(true)}
          title={t("panels.bookmarks.newGroup")}
          aria-label={t("panels.bookmarks.newGroup")}
        >
          +
        </button>
        {onClose && (
          <button onClick={onClose} className="titlebar-btn" style={{ marginLeft: "auto" }} title={text.close}>
            ×
          </button>
        )}
      </div>

      {naming && (
        <div className="bm-group-new">
          <input
            autoFocus
            value={newGroup}
            placeholder={t("panels.bookmarks.groupName")}
            aria-label={t("panels.bookmarks.groupName")}
            onChange={(e) => setNewGroup(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitGroup();
              if (e.key === "Escape") {
                cancelledRef.current = true;
                setNewGroup("");
                setNaming(false);
              }
            }}
            onBlur={submitGroup}
          />
        </div>
      )}

      <div className="bm-list">
        {shown === 0 && store.groups.length === 0 ? (
          <div className="bm-empty">
            <svg width="24" height="24" viewBox="0 0 16 16" fill="none" className="bm-empty-icon" aria-hidden="true">
              <path d={ICONS.file} stroke="currentColor" strokeWidth="1" fill="none" strokeLinejoin="round" />
            </svg>
            <p>{text.empty}</p>
            <p className="bm-empty-hint">{text.hint}</p>
          </div>
        ) : (
          sections.map((section) =>
            section.group === null ? (
              section.items.map(renderItem)
            ) : (
              <div key={section.group} className="bm-group">
                <div className="bm-group-header">
                  <button
                    className="bm-group-toggle"
                    onClick={() => toggleSection(section.group as string)}
                    aria-expanded={!closed.has(section.group)}
                  >
                    <span className="bm-group-arrow">{closed.has(section.group) ? "▸" : "▾"}</span>
                    <span className="bm-group-name">{section.group}</span>
                    <span className="bm-header-count">{section.items.length}</span>
                  </button>
                  <button
                    className="bm-remove-btn bm-group-remove"
                    onClick={() => onChange(removeGroup(store, section.group as string))}
                    title={t("panels.bookmarks.removeGroup")}
                    aria-label={t("panels.bookmarks.removeGroupNamed", { name: section.group })}
                  >
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
                {!closed.has(section.group) && section.items.map(renderItem)}
              </div>
            )
          )
        )}
      </div>
    </div>
  );
}
