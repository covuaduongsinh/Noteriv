"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { NoteRef, VaultAdapter } from "@noteriv/core/vault-adapter";
import { aliasesOf } from "./BacklinksPanel";
import { t } from "../i18n";
import { useLocale } from "../i18n/react";

export interface QuickOpenLabels {
  placeholder: string;
  empty: string;
  /** Shown before the path when a note was found by one of its aliases; `{alias}` is the alias. */
  alsoCalled: string;
}

const defaultLabels = (): QuickOpenLabels => ({
  placeholder: t("panels.quickOpen.placeholder"),
  empty: t("panels.quickOpen.empty"),
  alsoCalled: t("panels.quickOpen.alsoCalled"),
});

export interface QuickOpenProps {
  /** Lists what can be opened. The host decides: the web app lists notes, the desktop app every file. */
  load: () => Promise<NoteRef[]>;
  /** A note's other names (its `aliases` property) by note id, so it can be found by them too. */
  loadAliases?: () => Promise<Map<string, string[]>>;
  onSelect: (id: string) => void;
  onClose: () => void;
  labels?: Partial<QuickOpenLabels>;
}

/**
 * `loadAliases` from an adapter that lists every note's front matter head in one request (the web app's). Undefined
 * when it cannot: reading every note for its aliases is too much for a dialog opened by a keystroke.
 */
export function aliasesFromHeads(adapter: VaultAdapter): QuickOpenProps["loadAliases"] {
  if (!adapter.frontmatterHeads) return undefined;
  return async () => {
    const found = new Map<string, string[]>();
    for (const { ref, head } of (await adapter.frontmatterHeads?.()) ?? []) {
      const names = aliasesOf(head, ref.name.replace(/\.md$/i, ""));
      if (names.length > 0) found.set(ref.id, names);
    }
    return found;
  };
}

export default function QuickOpen({ load, loadAliases, onSelect, onClose, labels }: QuickOpenProps) {
  useLocale();
  const text = { ...defaultLabels(), ...labels };
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<NoteRef[]>([]);
  const [filtered, setFiltered] = useState<NoteRef[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Load all notes on mount
  useEffect(() => {
    let cancelled = false;
    load().then((entries) => {
      if (!cancelled) setNotes(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  // Aliases by note id, so a note can be found by its other names.
  const [aliases, setAliases] = useState<Map<string, string[]>>(new Map());
  useEffect(() => {
    if (!loadAliases) return;
    let cancelled = false;
    loadAliases()
      .then((found) => {
        if (!cancelled) setAliases(found);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadAliases]);

  // Filter notes as query changes
  useEffect(() => {
    if (!query.trim()) {
      setFiltered(notes.slice(0, 50));
      setSelectedIdx(0);
      return;
    }
    const lower = query.toLowerCase();
    const matches = notes
      .filter(
        (n) =>
          n.name.toLowerCase().includes(lower) ||
          n.path.toLowerCase().includes(lower) ||
          (aliases.get(n.id) ?? []).some((a) => a.toLowerCase().includes(lower))
      )
      .slice(0, 50);
    setFiltered(matches);
    setSelectedIdx(0);
  }, [query, notes, aliases]);

  /** The alias that matched, when the name and path did not. */
  const matchedAlias = (n: NoteRef): string | null => {
    const lower = query.trim().toLowerCase();
    if (!lower) return null;
    if (n.name.toLowerCase().includes(lower) || n.path.toLowerCase().includes(lower)) return null;
    return (aliases.get(n.id) ?? []).find((a) => a.toLowerCase().includes(lower)) ?? null;
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[selectedIdx] as HTMLElement;
    if (item) item.scrollIntoView({ block: "nearest" });
  }, [selectedIdx]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filtered[selectedIdx]) {
          onSelect(filtered[selectedIdx].id);
          onClose();
        }
      }
    },
    [filtered, selectedIdx, onSelect, onClose]
  );

  return (
    <div className="palette-overlay" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <svg width="14" height="14" viewBox="0 0 14 14" className="palette-icon">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="none" />
            <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={text.placeholder}
            className="palette-input"
          />
        </div>

        <div className="palette-list" ref={listRef}>
          {filtered.map((n, i) => (
            <button
              key={n.id}
              className={`palette-item ${i === selectedIdx ? "palette-item-active" : ""}`}
              onClick={() => { onSelect(n.id); onClose(); }}
              onMouseEnter={() => setSelectedIdx(i)}
            >
              <span className="palette-item-name">{n.name}</span>
              <span className="palette-item-path">
                {matchedAlias(n) ? `${text.alsoCalled.replace("{alias}", matchedAlias(n)!)} · ` : ""}
                {n.path.replace(/\.(md|markdown)$/i, "")}
              </span>
            </button>
          ))}
          {filtered.length === 0 && <div className="palette-empty">{text.empty}</div>}
        </div>
      </div>
    </div>
  );
}
