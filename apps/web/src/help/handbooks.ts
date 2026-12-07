/**
 * The handbooks the portal's help shows (ADR 0274): the same Markdown pages as the docs site
 * (apps/docs/src/content/docs/en/<handbook>/<page>.md), one handbook per role, in English only.
 */
export const HANDBOOKS = ["learn", "teach", "manage"] as const;
export type HandbookId = (typeof HANDBOOKS)[number];

export interface HandbookPage {
  /** The file name without .md; the anchor of deep links such as /help#my-courses. */
  id: string;
  title: string;
  /** The page's name in the navigation, where it is shorter than the title (`sidebar.label`). */
  label: string;
  /** The page's Markdown, without front matter. */
  markdown: string;
}

/** A group of the navigation, as on the docs site (apps/docs/src/sidebar-groups.json); "" is the start page. */
export interface HandbookGroup {
  label: string;
  pages: string[];
}

export interface Handbook {
  id: HandbookId;
  title: string;
  /** The handbook's overview (its index.md), Markdown. */
  intro: string;
  pages: HandbookPage[];
  groups: HandbookGroup[];
}

/** Where a handbook is served from (app/help-content). */
export const handbookUrl = (id: HandbookId) => `/help-content/en/${id}`;

/**
 * A heading's anchor as the docs site makes it (github-slugger): lower case, without punctuation,
 * spaces as dashes; "AI assistants (MCP)" becomes "ai-assistants-mcp". A deep link to a part of a
 * page is /help#<page>/<anchor>.
 */
export const slug = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** The headings (## and ###) of a page's Markdown with their anchors; a repeated heading gets -1, -2 … */
export function headingsOf(markdown: string): { level: 2 | 3; text: string; id: string }[] {
  const seen = new Map<string, number>();
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  let fence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fence = !fence;
    const m = !fence && /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = m[2]!.replace(/[*_`]/g, "");
    const base = slug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ level: m[1]!.length as 2 | 3, text, id: n ? `${base}-${n}` : base });
  }
  return out;
}
