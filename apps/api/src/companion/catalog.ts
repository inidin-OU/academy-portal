/**
 * The open catalog searched by meaning (ADR 0149). Courses an organisation lists publicly are public
 * data: their title, summary and the titles of their modules and lessons get a vector from the
 * platform's embeddings, and a wish is compared with them. Courses that aren't listed publicly never
 * get one: an organisation's own courses stay with words (ADR 0144).
 */

import { createHash } from "node:crypto";
import type { LearningWish } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { CommonsStore } from "../commons/store.js";
import { warnIgnored } from "../logging/ignored.js";

/** How close a course has to be to count, on normalised vectors (cosine). */
const NEAR = 0.35;
/** At most this many near courses. */
const NEAR_LIMIT = 12;
const BATCH = 32;

const textOf = (c: { title: string; summary: string | null; outline: string | null }) =>
  [c.title, c.summary ?? "", c.outline ?? ""].join("\n").slice(0, 6000);

/** Gives listed courses without a current vector one, and drops the vectors of courses no longer listed. */
export async function indexPublicCourses(sql: Sql, store: CommonsStore): Promise<number> {
  if (!(await store.embedder())) return 0;
  await sql`
    delete from public_course_vectors v using courses c where c.id = v.course_id and not (c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null)
  `;
  const courses = await sql<
    { id: string; title: string; summary: string | null; outline: string | null; hash: string | null }[]
  >`
    select c.id, c.title, c.summary, v.source_hash as hash,
      (select string_agg(m.title || ': ' || coalesce((select string_agg(lo.title, '; ' order by lo.position) from learning_objects lo where lo.module_id = m.id and lo.trashed_at is null), ''), '\n' order by m.position)
        from course_modules m where m.course_id = c.id and m.trashed_at is null) as outline
    from courses c left join public_course_vectors v on v.course_id = c.id
    where c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null
  `;
  const due = courses
    .map((c) => ({ ...c, text: textOf(c) }))
    .map((c) => ({ ...c, next: createHash("sha256").update(c.text).digest("hex") }))
    .filter((c) => c.next !== c.hash);
  let n = 0;
  for (let i = 0; i < due.length; i += BATCH) {
    const batch = due.slice(i, i + BATCH);
    const done = await store.embed(
      batch.map((c) => c.text),
      "catalog_embedding",
    );
    if (!done) break;
    for (const [j, c] of batch.entries()) {
      await sql`
        insert into public_course_vectors (course_id, source_hash, embedding) values (${c.id}, ${c.next}, ${done.vectors[j]!})
        on conflict (course_id) do update set source_hash = excluded.source_hash, embedding = excluded.embedding, updated_at = now()
      `;
      n++;
    }
  }
  return n;
}

/**
 * Publicly listed courses close in meaning to a wish, in the person's cell; the organisation's
 * own when `others` is false. Only the wish's topic, area and technologies are embedded: no goal,
 * prior knowledge or context, and nothing about the person.
 */
export async function nearCourses(
  sql: Sql,
  store: CommonsStore,
  tenantId: string,
  wish: LearningWish,
  others: boolean,
): Promise<{ id: string; tenantId: string; score: number }[]> {
  const query = [wish.topic, wish.area, ...wish.technologies].filter(Boolean).join(", ");
  if (!query) return [];
  const done = await store
    .embed([query], "catalog_search")
    .catch(
      warnIgnored("companion.catalog-embed", "the catalogue search's embedding failed: no courses are suggested", null),
    );
  const q = done?.vectors[0];
  if (!q) return [];
  const rows = await sql<{ id: string; tenantId: string; embedding: number[] }[]>`
    select c.id, c.tenant_id, v.embedding from public_course_vectors v join courses c on c.id = v.course_id join tenants t on t.id = c.tenant_id
    where c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null and t.cell_id = (select cell_id from tenants where id = ${tenantId})
      ${others ? sql`` : sql`and c.tenant_id = ${tenantId}`}
  `;
  return rows
    .map((r) => ({ id: r.id, tenantId: r.tenantId, score: r.embedding.reduce((s, x, i) => s + x * (q[i] ?? 0), 0) }))
    .filter((r) => r.score >= NEAR)
    .sort((a, b) => b.score - a.score)
    .slice(0, NEAR_LIMIT);
}
