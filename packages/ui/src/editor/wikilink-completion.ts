import { EditorView } from "@codemirror/view";
import { CompletionContext, autocompletion, type Completion } from "@codemirror/autocomplete";
import type { VaultAdapter } from "@noteriv/core/vault-adapter";
import { readProperties } from "@noteriv/core/properties";
import { slashCompletions } from "./slash-commands";
import { t } from "../i18n";

/** What a suggestion is called: the bare file name (web) or the vault-relative path (desktop, where names can repeat). */
export type WikilinkLabel = "name" | "path";

/** Another name a note goes by (its `aliases` property), with the note's label. */
interface AliasEntry {
  alias: string;
  note: string;
}

interface CachedNotes {
  time: number;
  /** Which label style the entries were built with, so a change does not serve stale labels. */
  label: WikilinkLabel;
  entries: string[];
  aliases: AliasEntry[];
}

const CACHE_TTL = 5000;
// Per adapter: a vault switch hands the editor a different adapter, so entries never leak across vaults.
const cache = new WeakMap<VaultAdapter, CachedNotes>();

/** The `aliases` (or `alias`) property of a front matter block, as a list. */
function aliasesIn(frontmatter: string): string[] {
  return readProperties(frontmatter).properties.flatMap((p) => {
    if (p.complex || (p.key !== "aliases" && p.key !== "alias")) return [];
    if (Array.isArray(p.value)) return p.value.filter((v) => v.trim() !== "");
    return typeof p.value === "string" && p.value.trim() ? [p.value] : [];
  });
}

async function loadLabels(adapter: VaultAdapter, label: WikilinkLabel): Promise<{ entries: string[]; aliases: AliasEntry[] }> {
  const now = Date.now();
  const hit = cache.get(adapter);
  if (hit && hit.label === label && now - hit.time < CACHE_TTL) return hit;

  try {
    const labelOf = (n: { path: string; name: string }) => (label === "path" ? n.path : n.name).replace(/\.(md|markdown)$/i, "");
    const notes = await adapter.listNotes();
    const entries = notes.map(labelOf);
    // Aliases only where the vault hands out front matter without reading every note.
    const heads = adapter.frontmatterHeads ? await adapter.frontmatterHeads().catch(() => []) : [];
    const aliases = heads.flatMap(({ ref, head }) => aliasesIn(head).map((alias) => ({ alias, note: labelOf(ref) })));
    cache.set(adapter, { time: now, label, entries, aliases });
    return { entries, aliases };
  } catch {
    return { entries: hit?.entries ?? [], aliases: hit?.aliases ?? [] };
  }
}

/** The completion source itself (exported for tests; hosts use wikilinkAutocompletion). */
export function wikilinkCompletions(getAdapter: () => VaultAdapter | null, label: WikilinkLabel) {
  return async (context: CompletionContext) => {
    const line = context.state.doc.lineAt(context.pos);
    const textBefore = line.text.slice(0, context.pos - line.from);
    const match = textBefore.match(/\[\[([^\]]*)$/);
    if (!match) return null;

    const adapter = getAdapter();
    if (!adapter) return null;

    const query = match[1].toLowerCase();
    const from = context.pos - match[1].length;

    const { entries: labels, aliases } = await loadLabels(adapter, label);

    // Put `insert` and the closing `]]` in place of the query and any `]]` already there.
    const insertLink = (insert: string) => (view: EditorView, _completion: Completion, from: number, to: number) => {
      // Count how many ] chars exist right after the cursor
      const docLen = view.state.doc.length;
      let closingBrackets = 0;
      for (let i = to; i < Math.min(to + 2, docLen); i++) {
        if (view.state.doc.sliceString(i, i + 1) === "]") closingBrackets++;
        else break;
      }
      // Replace from query start through any existing ]], always end with ]]
      const replaceTo = to + closingBrackets;
      const text = insert + "]]";
      view.dispatch({
        changes: { from, to: replaceTo, insert: text },
        selection: { anchor: from + text.length },
      });
    };

    const options: Completion[] = labels
      .filter((l) => !query || l.toLowerCase().includes(query))
      .slice(0, 30)
      .map((l) => ({ label: l, apply: insertLink(l) }));

    // An alias links to its note and shows the alias: [[Note|alias]].
    if (query) {
      for (const a of aliases) {
        if (options.length >= 40) break;
        if (!a.alias.toLowerCase().includes(query)) continue;
        options.push({ label: a.alias, detail: t("editor.wikilinkAliasOf", { note: a.note }), apply: insertLink(`${a.note}|${a.alias}`) });
      }
    }

    return {
      from,
      options,
      filter: false,
    };
  };
}

/**
 * `[[` completion over the vault's notes. `getAdapter` is read on every keystroke, so the editor can be built once
 * and still follow a later adapter (it returns null while none is available and suggestions simply stay off).
 */
export function wikilinkAutocompletion(getAdapter: () => VaultAdapter | null, label: WikilinkLabel = "name") {
  return autocompletion({
    // The `/` command menu shares this autocompletion, so the two menus never compete.
    override: [wikilinkCompletions(getAdapter, label), slashCompletions],
    activateOnTyping: true,
    defaultKeymap: true,
  });
}
