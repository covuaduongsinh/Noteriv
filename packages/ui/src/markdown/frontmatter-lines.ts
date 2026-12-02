import { splitFrontmatter } from "@noteriv/core/frontmatter-utils";

/**
 * How many lines the properties block (YAML frontmatter) at the top of a note takes, fences included. 0 when there
 * is none. Those lines are YAML, not markdown: a `# comment` in them is not a heading.
 */
export function frontmatterLineCount(text: string): number {
  const { frontmatter } = splitFrontmatter(text);
  return frontmatter ? frontmatter.replace(/\r?\n$/, "").split("\n").length : 0;
}
