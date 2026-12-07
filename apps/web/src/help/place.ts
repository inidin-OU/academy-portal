import type { Handbook, HandbookId } from "./handbooks";

/** The tab names of the handbooks (help.audiences), and the anchors deep links used before (#learners …). */
export const AUDIENCE: Record<HandbookId, "learners" | "trainers" | "admins"> = {
  learn: "learners",
  teach: "trainers",
  manage: "admins",
};

/** Where the address points: a handbook, a page in it ("" its start page), and a part of the page. */
export interface Place {
  book: HandbookId;
  page: string;
  part?: string;
}

/**
 * What a "#…" names: "#teach" a handbook, "#msteams" a page, "#integrations/ai" a part of a page, and
 * "#trainers" (as before) a handbook. A page wins over an old handbook name: "#learners" is the
 * administrators' page Learners where that handbook is shown (help audit H02), else the learners'
 * handbook. Null when no shown handbook has it.
 */
export function placeOf(hash: string, books: Partial<Record<HandbookId, Handbook>>): Place | null {
  const [name = "", part] = decodeURIComponent(hash.replace(/^#/, "")).split("/");
  if (!name) return null;
  const ids = Object.keys(books) as HandbookId[];
  const book = ids.find((id) => name === id);
  if (book) return { book, page: "" };
  const holder = ids.find((id) => books[id]!.pages.some((p) => p.id === name));
  if (holder) return { book: holder, page: name, part };
  const named = ids.find((id) => name === AUDIENCE[id]);
  return named ? { book: named, page: "" } : null;
}

/**
 * Where a link between handbook pages (/en/manage/lti/#part, as the docs site writes it) leads: into the
 * help when its handbook is shown, else to that page of the docs site, which has every handbook (help
 * audit H13: a trainer's link into the administrators' handbook). Null when neither can show it.
 */
export function handbookLink(
  href: string,
  shown: readonly HandbookId[],
  docsSite: string | null,
): { href: string; site: boolean } | null {
  const m = /^\/en\/(learn|teach|manage)\/(?:([a-z0-9-]+)\/?)?(?:#([a-z0-9-]+))?$/.exec(href);
  if (!m) return { href, site: false };
  const [, book, page, part] = m;
  if (shown.includes(book as HandbookId))
    return { href: page ? `/help#${page}${part ? `/${part}` : ""}` : `/help#${book}`, site: false };
  return docsSite ? { href: `${docsSite}${href}`, site: true } : null;
}
