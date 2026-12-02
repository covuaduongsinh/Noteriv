"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NoteDates, NoteRef, NoteSearchHit, VaultAdapter } from "@noteriv/core/vault-adapter";
import {
  isPlainQuery,
  matchNote,
  parseSearch,
  prefilterTerms,
  replaceInText,
  replaceTarget,
  type SearchNode,
} from "@noteriv/core/search-query";
import { t } from "../i18n";
import { useLocale } from "../i18n/react";
import { adapterNoteEditor, mapLimited, type NoteEditor } from "./note-edit";

export interface VaultSearchLabels {
  placeholder: string;
  noResults: string;
  /** Shown under `noResults`: what to try instead. */
  noResultsHint: string;
  hint: string;
}

const defaultLabels = (): VaultSearchLabels => ({
  placeholder: t("panels.vaultSearch.placeholder"),
  noResults: t("panels.vaultSearch.noResults"),
  noResultsHint: t("panels.vaultSearch.noResultsHint"),
  hint: t("panels.vaultSearch.hint"),
});

export interface VaultSearchProps {
  adapter: VaultAdapter;
  /** Opens the note, at `line` (1-based) when the result is a matching line. */
  onOpen: (ref: NoteRef, line?: number) => void;
  onClose: () => void;
  labels?: Partial<VaultSearchLabels>;
  /** Wait after the last keystroke before searching (ms). */
  debounceMs?: number;
  /** How "Replace" changes notes (through their open tabs). Default: straight through the adapter. */
  editNote?: NoteEditor;
}

export interface Row {
  ref: NoteRef;
  line?: number;
  text: string;
}

/** One row per matching line (or per note when the backend gives no lines). */
function toRows(hits: NoteSearchHit[]): Row[] {
  const rows: Row[] = [];
  for (const h of hits) {
    if (h.matches && h.matches.length > 0) {
      for (const m of h.matches) rows.push({ ref: h.ref, line: m.line, text: m.text });
    } else {
      rows.push({ ref: h.ref, text: h.snippet.replace(/<\/?b>/g, "") });
    }
  }
  return rows;
}

/** How results are ordered: as found (the backend's ranking), by note name, or by a note's dates. */
export type SearchSort = "relevance" | "nameAsc" | "nameDesc" | "modifiedNew" | "modifiedOld" | "createdNew" | "createdOld";

const NAME_SORTS: SearchSort[] = ["relevance", "nameAsc", "nameDesc"];
const DATE_SORTS: SearchSort[] = ["modifiedNew", "modifiedOld", "createdNew", "createdOld"];

/**
 * Rows ordered by `sort`, note by note: a note's rows stay together, in line order. Notes without dates (when the
 * vault has none for them) come last. "relevance" keeps the order the search gave.
 */
export function sortRows(rows: Row[], sort: SearchSort, dates: Record<string, NoteDates> | null = null): Row[] {
  if (sort === "relevance") return rows;
  const first = new Map<string, number>();
  rows.forEach((r, i) => {
    if (!first.has(r.ref.id)) first.set(r.ref.id, i);
  });
  const date = (r: Row): number | null => {
    const d = dates?.[r.ref.id];
    if (!d) return null;
    return sort === "createdNew" || sort === "createdOld" ? d.createdAt : d.modifiedAt;
  };
  const byNote = (a: Row, b: Row): number => {
    if (sort === "nameAsc" || sort === "nameDesc") {
      const c = a.ref.name.localeCompare(b.ref.name) || a.ref.path.localeCompare(b.ref.path);
      return sort === "nameAsc" ? c : -c;
    }
    const da = date(a);
    const db = date(b);
    if (da === null || db === null) return da === null ? (db === null ? 0 : 1) : -1;
    return sort === "modifiedNew" || sort === "createdNew" ? db - da : da - db;
  };
  return [...rows].sort(
    (a, b) =>
      byNote(a, b) ||
      first.get(a.ref.id)! - first.get(b.ref.id)! ||
      (a.line ?? 0) - (b.line ?? 0)
  );
}

/** The results as text, for "Copy results": each note's path, then its lines (`  12: text`). */
export function rowsAsText(rows: Row[]): string {
  const out: string[] = [];
  let last: string | null = null;
  for (const r of rows) {
    if (r.ref.id !== last) {
      out.push(r.ref.path.replace(/\.(md|markdown)$/i, ""));
      last = r.ref.id;
    }
    const line = r.text.trim();
    if (r.line !== undefined) out.push(`  ${r.line}: ${line}`);
    else if (line && line !== r.ref.path) out.push(`  ${line}`);
  }
  return out.join("\n");
}

/** The query with every word compared case-sensitively: the "Aa" button, as `match-case:` does for one part. */
export function matchCaseQuery(node: SearchNode): SearchNode {
  switch (node.kind) {
    case "term":
      return { ...node, caseSensitive: true };
    case "and":
    case "or":
      return { ...node, items: node.items.map(matchCaseQuery) };
    case "not":
    case "line":
      return { ...node, item: matchCaseQuery(node.item) };
    default:
      return node;
  }
}

/** Notes worth evaluating a query on: those containing a word every match needs, else every note. */
async function candidates(adapter: VaultAdapter, query: SearchNode): Promise<{ ref: NoteRef; content: string }[]> {
  const terms = prefilterTerms(query);
  const found = terms && adapter.notesContaining ? await adapter.notesContaining(terms) : null;
  if (found) return found;
  const read = await mapLimited(await adapter.listNotes(), 8, async (ref) => ({ ref, content: await adapter.readNote(ref.id) }));
  return read.filter((n): n is { ref: NoteRef; content: string } => n.content !== null);
}

/** A query with operators, evaluated here (the backend only knows plain words). */
/** Result rows shown at most (a broad query over a large vault would otherwise list thousands of lines). */
const MAX_ROWS = 500;

async function advancedSearch(adapter: VaultAdapter, query: SearchNode): Promise<{ rows: Row[]; notes: { ref: NoteRef; content: string }[] }> {
  const rows: Row[] = [];
  const notes: { ref: NoteRef; content: string }[] = [];
  for (const { ref, content } of await candidates(adapter, query)) {
    const m = matchNote(query, { path: ref.path, content });
    if (!m.matches) continue;
    notes.push({ ref, content });
    if (m.lines.length === 0) rows.push({ ref, text: ref.path });
    else for (const l of m.lines) rows.push({ ref, line: l.line, text: l.text });
  }
  rows.sort((a, b) => a.ref.path.localeCompare(b.ref.path) || (a.line ?? 0) - (b.line ?? 0));
  return { rows: rows.slice(0, MAX_ROWS), notes };
}

/**
 * Search across the vault as you type, results listed by matching line; Enter or a click opens the note at that line.
 * Plain words go to the adapter's ranked search (Postgres full-text on the web, a file scan on desktop); a query with
 * operators (OR, -, "…", /regex/, file:, path:, tag:, line:, [property]…) is evaluated here. "Replace" changes the
 * searched text in every matching note.
 */
export default function VaultSearch({ adapter, onOpen, onClose, labels, debounceMs = 250, editNote }: VaultSearchProps) {
  useLocale();
  const text = { ...defaultLabels(), ...labels };
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState("");
  /** After the first click of Replace: the notes it would change. */
  const [confirm, setConfirm] = useState<{ count: number; notes: NoteRef[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [rerun, setRerun] = useState(0);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [sort, setSort] = useState<SearchSort>("relevance");
  const [dates, setDates] = useState<Record<string, NoteDates> | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const edit = useMemo(() => editNote ?? adapterNoteEditor(adapter), [editNote, adapter]);

  const parsed = useMemo(() => (query.trim() ? parseSearch(query.trim()) : null), [query]);
  /** The parsed query as searched: every word case-sensitive while "Aa" is on. */
  const searched = useMemo(() => {
    if (!parsed || !("query" in parsed)) return null;
    return caseSensitive ? matchCaseQuery(parsed.query) : parsed.query;
  }, [parsed, caseSensitive]);
  const target = searched ? replaceTarget(searched) : null;
  const noteCount = useMemo(() => new Set(rows.map((r) => r.ref.id)).size, [rows]);
  const sorts = adapter.noteDates ? [...NAME_SORTS, ...DATE_SORTS] : NAME_SORTS;
  const shown = useMemo(() => sortRows(rows, sort, dates), [rows, sort, dates]);

  // A note's dates, the first time a sort by date is chosen.
  useEffect(() => {
    if (!DATE_SORTS.includes(sort) || dates || !adapter.noteDates) return;
    let cancelled = false;
    adapter
      .noteDates()
      .then((found) => !cancelled && setDates(found))
      .catch(() => !cancelled && setDates({}));
    return () => {
      cancelled = true;
    };
  }, [sort, dates, adapter]);

  const copyResults = async () => {
    try {
      await navigator.clipboard.writeText(rowsAsText(shown));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // The clipboard can be refused; there is nothing useful to do about it.
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // A new query drops the last replace notice; the search run again after a replace keeps it.
  useEffect(() => setNotice(""), [query]);

  useEffect(() => {
    setConfirm(null);
    const q = query.trim();
    if (!q) {
      setRows([]);
      setSelected(0);
      setSearching(false);
      setError(null);
      return;
    }
    if (parsed && "error" in parsed) {
      seq.current++; // a search still on its way must not fill the list
      setRows([]);
      setSearching(false);
      setError(parsed.error);
      return;
    }
    setError(null);
    setSearching(true);
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        // The backend's search knows plain words in any case only: operators and "Aa" are evaluated here.
        const next =
          searched && (caseSensitive || !isPlainQuery(q)) ? (await advancedSearch(adapter, searched)).rows : toRows(await adapter.search(q));
        if (mine !== seq.current) return; // a newer query is on its way
        setRows(next);
        setSelected(0);
      } catch {
        if (mine === seq.current) setRows([]);
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [query, parsed, searched, caseSensitive, adapter, debounceMs, rerun]);

  useEffect(() => {
    const item = listRef.current?.children[selected] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const open = useCallback(
    (row: Row) => {
      onOpen(row.ref, row.line);
      onClose();
    },
    [onOpen, onClose]
  );

  /** Replaces the searched text in every note listed (checked again on each note's current text). */
  /**
   * First click: counts the notes the replacement would really change (every matching note, not only the rows shown,
   * which may be the backend's ranked top results) and asks again. Second click: replaces, checking each note's
   * current text again.
   */
  async function replaceAll() {
    if (!target || !searched || busy) return;
    const query = searched;
    setBusy(true);
    setNotice("");
    try {
      if (confirm === null) {
        const { notes } = await advancedSearch(adapter, query);
        const affected = notes.filter((n) => replaceInText(n.content, target, replacement) !== n.content).map((n) => n.ref);
        setConfirm({ count: affected.length, notes: affected });
        return;
      }
      const notes = confirm.notes;
      setConfirm(null);
      let changed = 0;
      let failed = 0;
      for (const ref of notes) {
        let wanted = false;
        try {
          const ok = await edit(ref.id, (body) => {
            if (!matchNote(query, { path: ref.path, content: body }).matches) return null;
            const next = replaceInText(body, target, replacement);
            if (next === body) return null;
            wanted = true;
            return next;
          });
          if (ok) changed++;
          else if (wanted) failed++; // changed elsewhere meanwhile: not written
        } catch {
          failed++;
        }
      }
      setNotice(failed > 0 ? t("panels.vaultSearch.replacedSome", { count: changed, failed }) : t("panels.vaultSearch.replaced", { count: changed }));
      setRerun((n) => n + 1);
    } catch {
      setNotice(t("panels.vaultSearch.replaceFailed"));
    } finally {
      setBusy(false);
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[selected]) open(shown[selected]);
    }
  };

  const terms = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter((w) => w && !w.includes(":") && w !== "or" && !w.startsWith("-")), [query]);
  const highlight = (line: string) => {
    const lower = line.toLowerCase();
    const term = terms.map((w) => w.replace(/^"|"$/g, "")).find((w) => w && lower.includes(w));
    if (!term) return line;
    const i = lower.indexOf(term);
    return (
      <>
        {line.slice(0, i)}
        <mark className="search-highlight">{line.slice(i, i + term.length)}</mark>
        {line.slice(i + term.length)}
      </>
    );
  };

  return (
    <div className="palette-overlay" onClick={onClose}>
      <div className="palette palette-wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={text.placeholder}>
        <div className="palette-input-wrap">
          <svg width="14" height="14" viewBox="0 0 14 14" className="palette-icon" aria-hidden="true">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="none" />
            <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={text.placeholder}
            className="palette-input"
          />
          {searching && <span className="palette-spinner" />}
          <button
            type="button"
            className={`search-replace-toggle ${replacing ? "search-replace-toggle-on" : ""}`}
            onClick={() => setReplacing((r) => !r)}
            title={t("panels.vaultSearch.replaceToggle")}
            aria-pressed={replacing}
          >
            {t("panels.vaultSearch.replace")}
          </button>
        </div>
        <div className="search-replace-row" style={{ alignItems: "center" }}>
          <button
            type="button"
            className={`search-replace-toggle ${caseSensitive ? "search-replace-toggle-on" : ""}`}
            onClick={() => setCaseSensitive((c) => !c)}
            title={t("panels.vaultSearch.matchCase")}
            aria-label={t("panels.vaultSearch.matchCase")}
            aria-pressed={caseSensitive}
          >
            Aa
          </button>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SearchSort)}
            className="search-sort-select"
            style={{
              padding: "2px 6px",
              fontSize: 12,
              color: "var(--text-primary)",
              background: "var(--bg-primary)",
              border: "1px solid var(--border)",
              borderRadius: 4,
            }}
            aria-label={t("panels.vaultSearch.sortLabel")}
          >
            {sorts.map((s) => (
              <option key={s} value={s}>
                {t(`panels.vaultSearch.sort.${s}`)}
              </option>
            ))}
          </select>
          <span className="search-result-count" role="status" style={{ flex: 1, minWidth: 0, fontSize: 12, color: "var(--text-muted)" }}>
            {query.trim() && !error && !searching && rows.length > 0
              ? t("panels.vaultSearch.summary", {
                  results: t("panels.vaultSearch.resultCount", { count: rows.length }),
                  notes: t("panels.vaultSearch.noteCount", { count: noteCount }),
                })
              : ""}
          </span>
          {shown.length > 0 && (
            <button type="button" className="search-replace-toggle" onClick={() => void copyResults()}>
              {copied ? t("panels.vaultSearch.copied") : t("panels.vaultSearch.copyResults")}
            </button>
          )}
        </div>
        {replacing && (
          <div className="search-replace-row">
            <input
              type="text"
              value={replacement}
              onChange={(e) => {
                setReplacement(e.target.value);
                setConfirm(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") onClose();
              }}
              placeholder={t("panels.vaultSearch.replacePlaceholder")}
              className="search-replace-input"
              aria-label={t("panels.vaultSearch.replacePlaceholder")}
            />
            <button
              type="button"
              className={`search-replace-btn ${confirm ? "search-replace-btn-confirm" : ""}`}
              disabled={!target || noteCount === 0 || searching || busy}
              onClick={() => void replaceAll()}
              title={target ? undefined : t("panels.vaultSearch.replaceNoTarget")}
            >
              {confirm ? t("panels.vaultSearch.replaceConfirm", { count: confirm.count }) : t("panels.vaultSearch.replaceAll")}
            </button>
          </div>
        )}
        {replacing && !target && query.trim() && <div className="search-replace-note">{t("panels.vaultSearch.replaceNoTarget")}</div>}
        {notice && (
          <div className="search-replace-note" role="status">
            {notice}
          </div>
        )}
        <div className="palette-list palette-list-tall" ref={listRef} role="listbox">
          {shown.map((r, i) => (
            <button
              key={`${r.ref.id}:${r.line ?? i}`}
              role="option"
              aria-selected={i === selected}
              className={`palette-item palette-search-item ${i === selected ? "palette-item-active" : ""}`}
              onClick={() => open(r)}
              onMouseEnter={() => setSelected(i)}
            >
              <div className="search-result-top">
                <span className="search-result-file">{r.ref.name.replace(/\.(md|markdown)$/i, "")}</span>
                {r.line !== undefined && <span className="search-result-line">:{r.line}</span>}
              </div>
              <div className="search-result-text">{highlight(r.text)}</div>
            </button>
          ))}
          {error && <div className="palette-empty">{t("panels.vaultSearch.invalid", { what: t(`panels.vaultSearch.errors.${error}`) })}</div>}
          {!error && !searching && query.trim() && rows.length === 0 && (
            <div className="palette-empty">
              {text.noResults}
              <div style={{ fontSize: "0.85em", opacity: 0.75, marginTop: 4 }}>{text.noResultsHint}</div>
            </div>
          )}
          {!query.trim() && <div className="palette-empty">{text.hint}</div>}
        </div>
      </div>
    </div>
  );
}
