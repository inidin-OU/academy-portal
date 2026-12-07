/**
 * The copy check (ADR 0244): the course factory reads sources to understand them and writes its own
 * text, code and structure, also under an open licence. Without a model, a block is compared with the
 * pages its job read: runs of the same words, the same lines of code, and an outline that follows a
 * page heading by heading. What it finds names the page and the place, never the words.
 */

/** The rule every writing and planning step of the public path gets (ADR 0244). */
export const OWN_WORDS =
  "Sources and research are for understanding only. Write everything in your own words, with your own structure, your own examples and your own code: never take over a sentence, a passage, a code sample, an exercise or the outline of a source, also when its licence would allow it. A check compares what you write with the pages and sends copies back.";

/** Words in a row that count as taken over. */
export const COPY_WORDS = 12;
/** A line of code counts when it is at least this long (shorter ones are idioms everyone writes). */
const CODE_LINE_CHARS = 40;
/** Headings of a page in the same order that count as its outline taken over. */
const OUTLINE_HEADINGS = 4;

export interface CopyPage {
  url: string;
  text: string;
}

export interface CopyFinding {
  url: string;
  /** Where in the block: "explanation", "example:<key>", "exercise:<key>", "outline", … */
  part: string;
  kind: "words" | "code" | "outline";
  /** How many words in a row, lines, or headings. */
  size: number;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

function shingles(list: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= list.length; i++) out.add(list.slice(i, i + n).join(" "));
  return out;
}

/** The longest run of words of `text` that stands in the page as well (0 when none reaches `COPY_WORDS`). */
export function longestRun(text: string, page: Set<string>): number {
  const list = words(text);
  let best = 0;
  let run = 0;
  for (let i = 0; i + COPY_WORDS <= list.length; i++) {
    if (page.has(list.slice(i, i + COPY_WORDS).join(" "))) {
      run = run === 0 ? COPY_WORDS : run + 1;
      best = Math.max(best, run);
    } else run = 0;
  }
  return best;
}

const codeLines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter((l) => l.length >= CODE_LINE_CHARS);

/** Markdown headings, or short lines standing alone (how a page's read text keeps its headings). */
function headings(text: string): string[] {
  return text
    .split("\n")
    .map((l) => /^#{1,6}\s+(.+)$/.exec(l.trim())?.[1] ?? "")
    .map((h) => words(h).join(" "))
    .filter((h) => h.length >= 3);
}

/** The longest run of `mine` that a page's headings show in the same order, one after the other. */
function sameOrder(mine: string[], theirs: string[]): number {
  let best = 0;
  for (let i = 0; i < mine.length; i++) {
    for (let j = 0; j < theirs.length; j++) {
      let n = 0;
      while (i + n < mine.length && j + n < theirs.length && mine[i + n] === theirs[j + n]) n++;
      best = Math.max(best, n);
    }
  }
  return best;
}

/**
 * What of the block's parts stands on the pages: per page and part, the longest run of words, the
 * lines of code, and the outline. `parts` are the block's texts by place; `code` its files by place.
 */
export function copiedFrom(
  parts: { part: string; text: string }[],
  code: { part: string; text: string }[],
  pages: CopyPage[],
): CopyFinding[] {
  const found: CopyFinding[] = [];
  const outline = parts.flatMap((p) => headings(p.text));
  for (const page of pages) {
    const pageWords = shingles(words(page.text), COPY_WORDS);
    const pageLines = new Set(codeLines(page.text));
    for (const p of parts) {
      const run = longestRun(p.text, pageWords);
      if (run >= COPY_WORDS) found.push({ url: page.url, part: p.part, kind: "words", size: run });
    }
    for (const c of code) {
      const same = codeLines(c.text).filter((l) => pageLines.has(l)).length;
      if (same > 0) found.push({ url: page.url, part: c.part, kind: "code", size: same });
    }
    const order = sameOrder(outline, headings(page.text));
    if (order >= OUTLINE_HEADINGS) found.push({ url: page.url, part: "outline", kind: "outline", size: order });
  }
  return found;
}

/** A finding as the repair reads it: where, and from which page; never the words themselves. */
export function copyNote(f: CopyFinding): string {
  if (f.kind === "words")
    return `${f.part}: ${f.size} words in a row are the same as on ${f.url}; say it in your own words`;
  if (f.kind === "code")
    return `${f.part}: ${f.size} line(s) of code are the same as on ${f.url}; write your own code for it`;
  return `the block's outline follows ${f.url} for ${f.size} headings in the same order; build your own structure`;
}

/** Whether a text of the platform's own (a source's summary) took over words of the page it describes. */
export function takesOver(text: string, page: string): boolean {
  return longestRun(text, shingles(words(page), COPY_WORDS)) >= COPY_WORDS;
}
