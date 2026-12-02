import type { InlineRenderer, InlineReplacement } from "../types";

/**
 * Obsidian-style comments: `%%like this%%` inside a line, or a block between
 * two lines that hold only `%%`. They are for the writer: shown dimmed while
 * editing, and left out of the reading view.
 */

interface TextRange {
  from: number;
  to: number;
}

/** Inline code on a line, so a `%%` inside backticks is not read as a comment. */
function codeSpans(line: string): TextRange[] {
  const spans: TextRange[] = [];
  const regex = /(`+)[^`]*?\1/g;
  let match;
  while ((match = regex.exec(line)) !== null) {
    spans.push({ from: match.index, to: match.index + match[0].length });
  }
  return spans;
}

/** The `%%...%%` comments on one line, delimiters included. */
export function findInlineComments(line: string): TextRange[] {
  const code = codeSpans(line);
  const inCode = (pos: number) => code.some((s) => pos >= s.from && pos < s.to);
  const found: TextRange[] = [];
  let from = 0;
  while (from < line.length) {
    const open = line.indexOf("%%", from);
    if (open < 0) break;
    if (inCode(open)) {
      from = open + 2;
      continue;
    }
    const close = line.indexOf("%%", open + 2);
    if (close < 0) break;
    found.push({ from: open, to: close + 2 });
    from = close + 2;
  }
  return found;
}

/** Whether a line opens or closes a block comment. */
export function isCommentFence(line: string): boolean {
  return line.trim() === "%%";
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Comment: %%text%%. Shown dimmed while editing; the reading view hides
// `.md-comment` altogether. Runs before every other inline renderer, so
// markup inside a comment is not drawn.
export const commentRenderer: InlineRenderer = {
  name: "inline-comment",
  priority: 1,

  find(text: string, offset: number): InlineReplacement[] {
    return findInlineComments(text).map((range) => ({
      from: offset + range.from,
      to: offset + range.to,
      html: `<span class="md-comment">${escapeText(text.slice(range.from, range.to))}</span>`,
      className: "md-comment-wrapper",
    }));
  },
};

// Inline footnote: ^[text written in place]. The note is shown where it is
// written, small and raised, so it reads without a list at the bottom.
export const inlineFootnoteRenderer: InlineRenderer = {
  name: "inline-footnote",
  priority: 4, // Before [^1] references and links

  find(text: string, offset: number): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    const regex = /\^\[([^\]\n]+)\]/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      results.push({
        from: offset + match.index,
        to: offset + match.index + match[0].length,
        html: `<sup class="md-footnote-inline">${escapeText(match[1])}</sup>`,
        className: "md-footnote",
      });
    }
    return results;
  },
};
