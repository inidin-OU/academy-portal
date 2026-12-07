/**
 * Finding courses for a wish: its search words and the candidates from each source (the person's
 * organisation, a language's courses, the public catalogue, other organisations and meaning).
 */
import type { CourseMatch, LearningWish } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import type { CommonsStore } from "../../commons/store.js";
import type { Person } from "../memory.js";
import { nearCourses } from "../catalog.js";

/** Candidates per source. */
const CANDIDATES = 12;

/** The words of a wish to search courses by. */
export function wishTerms(wish: LearningWish): string[] {
  const text = [wish.topic, wish.area, wish.goal, ...wish.technologies].filter(Boolean).join(" ").toLowerCase();
  const words = text.match(/[\p{L}\p{N}#+.]{3,}/gu) ?? [];
  const stop = new Set([
    "want",
    "learn",
    "learning",
    "how",
    "the",
    "and",
    "for",
    "with",
    "ich",
    "möchte",
    "lernen",
    "wie",
    "man",
    "eine",
    "einen",
    "und",
    "mit",
    "für",
    "build",
    "make",
    "own",
    "my",
    "mein",
    "meine",
    "will",
    "would",
    "like",
  ]);
  return [...new Set(words.filter((w) => !stop.has(w)))].slice(0, 16);
}

/** A text-search query matching any of the words or longer ones (website → websites). */
const tsPrefixes = (terms: string[]) =>
  terms
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((t) => t.length >= 3)
    .map((t) => `${t}:*`)
    .join(" | ");

/** A course found for a wish, before the person's AI judges whether it fits. */
export interface Candidate {
  courseId: string;
  title: string;
  summary: string;
  source: CourseMatch["source"];
  organisation: string | null;
  href: string;
  priceCents: number | null;
  currency: string | null;
}

/**
 * Courses the person can reach in their organisation: ones they learn in, and ones listed to
 * join or buy. Ranked by the wish's words in title, summary and the lessons' skills.
 */
export async function ownCandidates(tx: Tx, p: Person, terms: string[]): Promise<Candidate[]> {
  if (!terms.length) return [];
  const query = tsPrefixes(terms);
  if (!query) return [];
  const rows = await tx<
    {
      id: string;
      title: string;
      summary: string;
      mine: boolean;
      priceCents: number | null;
      currency: string | null;
      rank: number;
    }[]
  >`
    select c.id, c.title, c.summary, course_access(c.id, ${p.userId}) as mine, c.price_cents, c.currency,
      ts_rank(to_tsvector('simple', c.title || ' ' || coalesce(c.summary, '')), to_tsquery('simple', ${query}))
        + case when exists (
            select 1 from course_modules m join learning_objects lo on lo.module_id = m.id
            where m.course_id = c.id and lo.skill_tags && ${terms}::text[]
          ) then 0.5 else 0 end as rank
    from courses c
    where c.status = 'published' and (course_access(c.id, ${p.userId}) or (c.listed_publicly and c.deactivated_at is null and c.trashed_at is null))
      and (to_tsvector('simple', c.title || ' ' || coalesce(c.summary, '')) @@ to_tsquery('simple', ${query})
           or exists (select 1 from course_modules m join learning_objects lo on lo.module_id = m.id where m.course_id = c.id and lo.skill_tags && ${terms}::text[]))
    order by rank desc, c.published_at desc
    limit ${CANDIDATES}
  `;
  return rows.map((r) => ({
    courseId: r.id,
    title: r.title,
    summary: r.summary ?? "",
    source: r.mine ? "mine" : "organisation",
    organisation: null,
    href: `/courses/${r.id}`,
    priceCents: r.mine ? null : r.priceCents,
    currency: r.mine ? null : r.currency,
  }));
}

/** For a language wish (ADR 0218): the courses that teach that language, the person's own and listed ones, by level. */
export async function languageCandidates(tx: Tx, p: Person, language: string): Promise<Candidate[]> {
  const rows = await tx<
    { id: string; title: string; summary: string; mine: boolean; priceCents: number | null; currency: string | null }[]
  >`
    select c.id, c.title, c.summary, course_access(c.id, ${p.userId}) as mine, c.price_cents, c.currency
    from courses c
    where c.status = 'published' and (course_access(c.id, ${p.userId}) or (c.listed_publicly and c.deactivated_at is null and c.trashed_at is null)) and split_part(c.target_language, '-', 1) = ${language}
    order by array_position(array['pre_a1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'], c.cefr_level), c.published_at desc
    limit ${CANDIDATES}
  `;
  return rows.map((r) => ({
    courseId: r.id,
    title: r.title,
    summary: r.summary ?? "",
    source: r.mine ? "mine" : "organisation",
    organisation: null,
    href: `/courses/${r.id}`,
    priceCents: r.mine ? null : r.priceCents,
    currency: r.mine ? null : r.currency,
  }));
}

/** For the platform's own learners: courses other organisations list publicly in the same cell. Public data only. */
export async function catalogCandidates(sql: Sql, p: Person, terms: string[]): Promise<Candidate[]> {
  const query = tsPrefixes(terms);
  if (!query) return [];
  const rows = await sql<
    {
      id: string;
      title: string;
      summary: string;
      priceCents: number | null;
      currency: string | null;
      slug: string;
      name: string;
    }[]
  >`
    select c.id, c.title, c.summary, c.price_cents, c.currency, t.slug, t.name
    from courses c
    join tenants t on t.id = c.tenant_id
    join organisation_profiles o on o.tenant_id = t.id and o.published
    where c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null and t.id <> ${p.tenantId}
      and t.cell_id = (select cell_id from tenants where id = ${p.tenantId})
      and to_tsvector('simple', c.title || ' ' || coalesce(c.summary, '')) @@ to_tsquery('simple', ${query})
    order by ts_rank(to_tsvector('simple', c.title || ' ' || coalesce(c.summary, '')), to_tsquery('simple', ${query})) desc
    limit ${CANDIDATES}
  `;
  return rows.map((r) => ({
    courseId: r.id,
    title: r.title,
    summary: r.summary ?? "",
    source: "catalog",
    organisation: r.name,
    href: `/o/${r.slug}/courses/${r.id}`,
    priceCents: r.priceCents,
    currency: r.currency,
  }));
}

/**
 * A free learner's own courses at other organisations (ADR 0352): the courses their account is booked
 * into or learns in there, through its own membership (`course_access`), listed or not. Found by the
 * wish's words (or, for a language wish, the language) and offered as theirs. Read on the owner
 * connection for those enrolments only; nothing else of the organisation's.
 */
export async function enrolledCandidates(
  sql: Sql,
  accountId: string,
  homeTenantId: string,
  terms: string[],
  language: string | null,
): Promise<Candidate[]> {
  const query = tsPrefixes(terms);
  if (!query && !language) return [];
  const rows = await sql<{ id: string; title: string; summary: string | null; slug: string; name: string }[]>`
    select c.id, c.title, c.summary, t.slug, t.name
    from courses c join tenants t on t.id = c.tenant_id
    where c.status = 'published' and c.tenant_id <> ${homeTenantId}
      and exists (select 1 from users m where m.account_id = ${accountId} and m.tenant_id = c.tenant_id and m.external and m.erased_at is null and course_access(c.id, m.id))
      and (${language ? sql`split_part(c.target_language, '-', 1) = ${language}` : sql`false`}
        ${
          query
            ? sql`or to_tsvector('simple', c.title || ' ' || coalesce(c.summary, '')) @@ to_tsquery('simple', ${query})
           or exists (select 1 from course_modules m join learning_objects lo on lo.module_id = m.id where m.course_id = c.id and lo.skill_tags && ${terms}::text[])`
            : sql``
        })
    order by c.published_at desc
    limit ${CANDIDATES}
  `;
  return rows.map((r) => ({
    courseId: r.id,
    title: r.title,
    summary: r.summary ?? "",
    source: "mine",
    organisation: r.name,
    href: `/o/${r.slug}/courses/${r.id}`,
    priceCents: null,
    currency: null,
  }));
}

/** Publicly listed courses close to the wish in meaning, as candidates. */
export async function nearCandidates(
  sql: Sql,
  store: CommonsStore,
  tx: Tx,
  p: Person & { platformLearner: boolean },
  wish: LearningWish,
): Promise<Candidate[]> {
  const near = await nearCourses(sql, store, p.tenantId, wish, p.platformLearner);
  const out: Candidate[] = [];
  for (const n of near) {
    if (n.tenantId === p.tenantId) {
      const [c] = await tx<
        {
          id: string;
          title: string;
          summary: string | null;
          mine: boolean;
          priceCents: number | null;
          currency: string | null;
        }[]
      >`
        select id, title, summary, course_access(id, ${p.userId}) as mine, price_cents, currency from courses where id = ${n.id}
      `;
      if (c)
        out.push({
          courseId: c.id,
          title: c.title,
          summary: c.summary ?? "",
          source: c.mine ? "mine" : "organisation",
          organisation: null,
          href: `/courses/${c.id}`,
          priceCents: c.mine ? null : c.priceCents,
          currency: c.mine ? null : c.currency,
        });
    } else {
      const [c] = await sql<
        {
          id: string;
          title: string;
          summary: string | null;
          priceCents: number | null;
          currency: string | null;
          slug: string;
          name: string;
        }[]
      >`
        select c.id, c.title, c.summary, c.price_cents, c.currency, t.slug, t.name from courses c join tenants t on t.id = c.tenant_id
        join organisation_profiles o on o.tenant_id = t.id and o.published where c.id = ${n.id}
      `;
      if (c)
        out.push({
          courseId: c.id,
          title: c.title,
          summary: c.summary ?? "",
          source: "catalog",
          organisation: c.name,
          href: `/o/${c.slug}/courses/${c.id}`,
          priceCents: c.priceCents,
          currency: c.currency,
        });
    }
  }
  return out;
}
