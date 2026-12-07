import type { KnowledgeLocation, KnowledgeReadGap, KnowledgeReadGapReason } from "@academy/contracts";

/**
 * What a reading left out (ADR 0511), and where each passage stands in its original. Both are kept
 * apart from the text: gaps with the document (`read_gaps`), places with each passage (`location`).
 * Places travel through the Markdown as comment lines the splitter reads and the content hash skips.
 */

export type { KnowledgeLocation, KnowledgeReadGap } from "@academy/contracts";

/** Pages named with one gap at most: enough to find them, not a list of thousands. */
export const MAX_GAP_PAGES = 100;

/** Pages as a sorted list without repeats, at most MAX_GAP_PAGES. */
const pageList = (pages: number[]) =>
  [...new Set(pages.filter((n) => Number.isInteger(n) && n > 0))].sort((x, y) => x - y).slice(0, MAX_GAP_PAGES);

/**
 * Adds a gap to a list; the same reason again adds up. A count of 0 is kept only for pages_unknown.
 * `pages`: the pages it is on, where the reader named them (ADR 0529).
 */
export function addGap(
  gaps: KnowledgeReadGap[],
  reason: KnowledgeReadGapReason,
  count: number,
  pages: number[] = [],
): KnowledgeReadGap[] {
  if (count <= 0 && reason !== "pages_unknown") return gaps;
  let gap = gaps.find((g) => g.reason === reason);
  if (gap) gap.count += Math.max(0, count);
  else gaps.push((gap = { reason, count: Math.max(0, count) }));
  const known = pageList([...(gap.pages ?? []), ...pages]);
  if (known.length) gap.pages = known;
  return gaps;
}

/** Two lists of gaps as one. */
export const joinGaps = (a: KnowledgeReadGap[], b: KnowledgeReadGap[]) =>
  b.reduce(
    (out, g) => addGap(out, g.reason, g.count, g.pages),
    a.map((g) => ({ ...g, ...(g.pages ? { pages: [...g.pages] } : {}) })),
  );

/** Read in part: passages weren't kept, or the reading has gaps. */
export const isPartial = (cutPassages: number, gaps: KnowledgeReadGap[] | null) =>
  cutPassages > 0 || Boolean(gaps?.length);

/** What Docling writes between two pages (or slides) when asked to (`md_page_break_placeholder`). */
export const PAGE_BREAK = "<!-- academy:page-break -->";

const LOCATION = /^\s*<!-- academy:loc (\{.*\}) -->\s*$/;

/** A line that says where the passages after it stand. `>` is escaped, so the comment can't end early. */
export const locationLine = (at: KnowledgeLocation) =>
  `<!-- academy:loc ${JSON.stringify(at).replace(/>/g, "\\u003e")} -->`;

/** The place a location line names, or null for any other line. */
export function locationOf(line: string): KnowledgeLocation | null {
  const raw = LOCATION.exec(line)?.[1];
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const pair = (x: unknown) =>
      Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n > 0)
        ? ([x[0], x[1]] as [number, number])
        : undefined;
    const at: KnowledgeLocation = {};
    if (pair(v.pages)) at.pages = pair(v.pages);
    if (Number.isInteger(v.slide) && (v.slide as number) > 0) at.slide = v.slide as number;
    if (typeof v.sheet === "string") at.sheet = v.sheet.slice(0, 200);
    return at;
  } catch {
    return null;
  }
}

/**
 * Docling's Markdown of a run of pages or slides with its page breaks turned into location lines.
 * Docling breaks only where the next page with content starts, so the parts match the pages one to
 * one only when every page gave something: then each part gets its own page. Pages Docling named as
 * failed (`failed`: its errors' `page_no`, ADR 0529) gave nothing for certain: when the parts match the
 * other pages one to one, each part gets its page and the failed ones are skipped. Otherwise all of
 * them get the run (from–to), never a guessed page, and the pages that gave nothing are counted (the
 * failed ones not again: they are counted with their error). Without a count of pages (a PDF whose
 * pages couldn't be counted) the breaks just go. `after`: text that belongs to a page or slide (a
 * slide's speaker notes, ADR 0529), put after that page's part, or, where the parts don't match the
 * pages, at the end with the page's own place.
 */
export function markPages(
  markdown: string,
  run: {
    first: number;
    count: number | null;
    unit: "page" | "slide";
    failed?: number[];
    after?: Map<number, string>;
  },
): { markdown: string; withoutText: number } {
  const parts = markdown.split(PAGE_BREAK);
  const { first, count, unit } = run;
  const at = (n: number): KnowledgeLocation => (unit === "slide" ? { slide: n } : { pages: [n, n] });
  const after = new Map(run.after ?? []);
  // What belongs to pages whose part isn't known: each with its own place, after the rest.
  const placedAfter = () =>
    [...after]
      .sort(([a], [b]) => a - b)
      .map(([n, text]) => `\n\n${locationLine(at(n))}\n\n${text}`)
      .join("");
  if (count === null || count <= 0) return { markdown: `${parts.join("\n\n")}${placedAfter()}`, withoutText: 0 };
  const failed = new Set((run.failed ?? []).filter((n) => n >= first && n < first + count));
  const pages = Array.from({ length: count }, (_, i) => first + i).filter((n) => !failed.has(n));
  if (parts.length === pages.length) {
    const own = parts.map((p, i) => {
      const n = pages[i]!;
      const more = after.get(n);
      after.delete(n);
      return `${locationLine(at(n))}\n\n${p.trim()}${more ? `\n\n${more}` : ""}`;
    });
    return { markdown: `${own.join("\n\n")}${placedAfter()}`, withoutText: 0 };
  }
  const range: KnowledgeLocation = unit === "slide" ? {} : { pages: [first, first + count - 1] };
  const head = unit === "slide" ? "" : `${locationLine(range)}\n\n`;
  return {
    markdown: `${head}${parts.join("\n\n")}${placedAfter()}`,
    withoutText: Math.max(0, pages.length - parts.length),
  };
}

/** A picture Docling left as a placeholder (not embedded: not to be described, or past the most). */
const PLACEHOLDER = /<!--\s*image\s*-->/gi;

/** How many pictures stand in a Markdown as placeholders, unread. */
export const placeholders = (markdown: string) => markdown.match(PLACEHOLDER)?.length ?? 0;
