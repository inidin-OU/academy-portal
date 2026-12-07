import { createHash } from "node:crypto";
import { MarkdownSplitter, textLines, type Passage } from "./markdown-stream.js";

export type { Passage } from "./markdown-stream.js";
export { CONTINUED, cellsOf, splitLongRow, splitTable } from "./markdown-stream.js";

/**
 * Cuts Markdown along its outline: each section's prose goes through splitText and its tables row
 * by row, so a passage never spans two sections and carries the headings it belongs to. The same
 * splitter cuts files of any size block by block (ADR 0472).
 */
export function splitMarkdown(markdown: string): Passage[] {
  const splitter = new MarkdownSplitter();
  const out: Passage[] = [];
  for (const { line } of textLines(markdown)) {
    splitter.push(line);
    out.push(...splitter.drain());
  }
  out.push(...splitter.end());
  return out;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

/** The headings of a document, for the analysis (its outline without the prose). */
export function outline(markdown: string, max = 60): string[] {
  const out: string[] = [];
  for (const line of markdown.split("\n")) {
    const h = HEADING.exec(line);
    if (h) out.push(`${"  ".repeat(h[1]!.length - 1)}${h[2]!.trim()}`);
    if (out.length >= max) break;
  }
  return out;
}

/** Same text, same hash: whitespace and line endings don't count. */
export const contentHash = (markdown: string) =>
  createHash("sha256").update(markdown.replace(/\s+/g, " ").trim()).digest("hex");
