// Pure helpers of the canvas cards: no React, no DOM, no I/O, so all of it is tested (test/canvas-cards.test.tsx).
// Ported from upstream desktop's canvas/FileCard.tsx and Canvas.tsx (3.0.7), adapted to the plugin API.

import type { CanvasEdge, CanvasEnd } from "@noteriv/core/canvas-utils";
import { subpathLabel, subpathPage } from "@noteriv/core/canvas-utils";
import { truncateEmbed } from "@noteriv/core/embed-utils";
import { LinkIndex } from "@noteriv/core/link-resolve";
import { markdownToHTML } from "@noteriv/core/markdown-to-html";
import { sanitizeHtml } from "@noteriv/core/sanitize-html";

/** How many lines of a note a card shows; the card says how many more there are. */
export const NOTE_CARD_LINES = 300;

/**
 * A note's markdown as HTML for a card. Note text is not trusted (a vault is synced from other machines), so the
 * result always goes through the sanitizer. Wiki links become the `.md-wikilink` spans the app opens on a click,
 * the way an embedded note shows them; code is left alone. `moreLines` words the line under a cut note.
 */
export function noteCardHtml(markdown: string, moreLines: (count: number) => string): string {
  const { text, hiddenLines } = truncateEmbed(markdown, NOTE_CARD_LINES);
  const attr = (s: string) => s.replace(/"/g, "&quot;");
  let html = markdownToHTML(text)
    .split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/!?\[\[([^\]|<>]+)(?:\|([^\]<>]+))?\]\]/g, (_all, target: string, alias?: string) => {
            const shown = (alias ?? target).trim();
            return `<span class="md-wikilink" data-target="${attr(target.trim())}">${shown}</span>`;
          })
    )
    .join("");
  if (hiddenLines > 0) html += `<div class="embed-truncated">${moreLines(hiddenLines)}</div>`;
  return sanitizeHtml(html);
}

/** An image `src` in a note that names a file of the vault (to be loaded through the vault), not a web address. */
export function isVaultImageSrc(src: string): boolean {
  return !!src && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(src);
}

/** The note a wiki link of a note card points at, among the vault's notes; null when there is none. */
export function wikiLinkNote(notePaths: string[], target: string): string | null {
  const file = target.split("#")[0].split("|")[0].trim();
  if (!file) return null;
  return new LinkIndex(notePaths).note(file);
}

/**
 * The fields an edge keeps for a choice of ends. Only what differs from the file format's own default (nothing at
 * the start, an arrow at the end) is written, so a plain edge stays as other apps write it.
 */
export function edgeEndFields(from: CanvasEnd, to: CanvasEnd): Pick<CanvasEdge, "fromEnd" | "toEnd"> {
  return { fromEnd: from === "arrow" ? "arrow" : undefined, toEnd: to === "none" ? "none" : undefined };
}

/** The part of a file a card is narrowed to, for its title: a heading, a block, or a PDF page (worded by `page`). */
export function subpathText(subpath: string | undefined, page: (n: number) => string): string {
  const n = subpathPage(subpath);
  return n ? page(n) : subpathLabel(subpath);
}

/** Media types of the files a card plays or shows from their bytes. */
const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", "3gp": "audio/3gpp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", ogv: "video/ogg",
  pdf: "application/pdf",
};

/** A web attachment as a card keeps it (`VaultFile.path`): its download URL, then `#` and the file's name. */
const ATTACHMENT_REF = /^(?:https?:\/\/|\/)[^#]*\/download#([^/]+)$/;

/** The name of a card's file: the last part of its path, or the name a web attachment's reference carries. */
export function cardFileName(file: string): string {
  const named = ATTACHMENT_REF.exec(file)?.[1];
  if (named) {
    try {
      return decodeURIComponent(named);
    } catch {
      return named;
    }
  }
  return file.split(/[\\/]/).pop() || file;
}

/** Whether a card's file is a web attachment (shown by its name; it has no path in the vault to show). */
export function isAttachmentRef(file: string): boolean {
  return ATTACHMENT_REF.test(file);
}

/** The media type of a file, by its extension. */
export function mimeFor(file: string): string {
  const extension = cardFileName(file).split(/[?#]/)[0].split(".").pop()?.toLowerCase() || "";
  return MIME[extension] || "application/octet-stream";
}

/** What the canvas says after "Add notes from a folder". */
export interface FolderNoticeText {
  folderEmpty: string;
  noneAdded: string;
  added: (count: number) => string;
  skipped: (count: number) => string;
}

export function folderNotice(text: FolderNoticeText, notes: number, added: number, skipped: number): string {
  const already = skipped > 0 ? ` ${text.skipped(skipped)}` : "";
  if (added === 0) return notes === 0 ? text.folderEmpty : `${text.noneAdded}${already}`;
  return `${text.added(added)}${already}`;
}
