/** Sources a person gives a topic: adding, removing and listing them, and the pages a job reads from them. */
import { frame } from "../ai/material.js";
import type { KitGivenSourceView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { JobRow } from "./factory.js";
import type { ResearchTools } from "./research.js";
import { markOwn } from "./own-material.js";
import { approveSource, subjectWords } from "./sources-register.js";
import { HttpError } from "../errors.js";
import { debugIgnored } from "../logging/ignored.js";

/**
 * Sources a person gives a topic (ADR 0230): the course is built from them, e.g. the platform's own
 * help pages. The person lets each into the source register and answers for it; no check is made.
 * A section also takes the pages below its address that it links to (two links deep, at most
 * MAX_PAGES), found again at each job and let in as the same person's. With "only these sources" the
 * research neither searches nor lets other sources in for the topic.
 */

const MAX_PAGES = 30;
const DEPTH = 2;
const MATERIAL_CHARS = 40_000;

/** A given page as a job sees it: its address, title and headings (its text is read when needed). */
export interface GivenPage {
  url: string;
  title: string | null;
  headings: string[];
}

/** A person gives the topic a page or a section: let into the register on their word, the source id. */
export async function addGivenSource(
  sql: Sql,
  topicId: string,
  body: { url: string; title?: string | null; scope: "page" | "section"; basis: string },
  by: string | null,
): Promise<string> {
  // An organisation's word lets a source in for its own topics only (ADR 0245).
  const [topic] = await sql<{ tenantId: string | null }[]>`select tenant_id from kit_topics where id = ${topicId}`;
  const id = await approveSource(
    sql,
    { url: body.url, title: body.title ?? null },
    { kind: "person", account: by, basis: body.basis },
    topic?.tenantId ?? null,
  );
  if (!id) throw new HttpError(400, "kit_source_address", "only http and https addresses");
  await sql`
    insert into kit_topic_sources (topic_id, source_id, scope, added_by) values (${topicId}, ${id}, ${body.scope}, ${by})
    on conflict (topic_id, source_id) do update set scope = excluded.scope, root_id = null, added_by = excluded.added_by, added_at = now()
  `;
  return id;
}

/** Takes a given source off the topic, with the pages found below it; they stay in the register. */
export async function removeGivenSource(sql: Sql, topicId: string, sourceId: string): Promise<boolean> {
  const gone =
    await sql`delete from kit_topic_sources where topic_id = ${topicId} and (source_id = ${sourceId} or root_id = ${sourceId})`;
  return gone.count > 0;
}

/** The sources a person gave the topic, with how many pages below each a section took in. */
export async function givenSources(sql: Sql, topicId: string): Promise<KitGivenSourceView[]> {
  const rows = await sql<
    {
      sourceId: string;
      url: string;
      title: string | null;
      scope: "page" | "section";
      status: string;
      addedBy: string | null;
      addedAt: Date;
      pages: number;
    }[]
  >`
    select ts.source_id, s.url, s.title, ts.scope, s.status, a.name as added_by, ts.added_at,
      (select count(*)::int from kit_topic_sources c where c.topic_id = ts.topic_id and c.root_id = ts.source_id) as pages
    from kit_topic_sources ts join kit_sources s on s.id = ts.source_id left join accounts a on a.id = ts.added_by
    where ts.topic_id = ${topicId} and ts.root_id is null
    order by ts.added_at
  `;
  return rows.map((r) => ({ ...r, addedAt: r.addedAt.toISOString() }));
}

/** Whether the topic is built only from its given sources. */
export async function sourcesOnly(sql: Sql, topicId: string): Promise<boolean> {
  const [t] = await sql<{ sourcesOnly: boolean }[]>`select sources_only from kit_topics where id = ${topicId}`;
  return t?.sourcesOnly ?? false;
}

/** Below a section's address: the same site, the path under the section's folder. */
export function below(root: string, url: string): boolean {
  try {
    const r = new URL(root);
    const u = new URL(url);
    const folder = r.pathname.endsWith("/") ? r.pathname : r.pathname.replace(/[^/]*$/, "");
    return u.origin === r.origin && u.pathname.startsWith(folder) && u.toString() !== r.toString();
  } catch {
    return false;
  }
}

const headingsOf = (text: string) =>
  [...text.matchAll(/^#{1,3}\s+(.+)$/gm)]
    .map((m) => m[1]!.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 12);

/** The topic's given pages for a job, found once per job; sections are walked again and new pages let in as the person's. */
export async function ensureGiven(t: ResearchTools, job: JobRow): Promise<GivenPage[]> {
  if (job.state.given) return job.state.given;
  const roots = await t.sql<
    { sourceId: string; url: string; scope: "page" | "section"; addedBy: string | null; language: string }[]
  >`
    select ts.source_id, s.url, ts.scope, ts.added_by, t.language
    from kit_topic_sources ts join kit_sources s on s.id = ts.source_id join kit_topics t on t.id = ts.topic_id
    where ts.topic_id = ${job.topicId} and ts.root_id is null and s.status in ('ok', 'changed')
    order by ts.added_at
  `;
  const pages: GivenPage[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const queue = [{ url: root.url, depth: 0 }];
    while (queue.length && pages.length < MAX_PAGES) {
      const { url, depth } = queue.shift()!;
      if (seen.has(url)) continue;
      seen.add(url);
      const page = await t
        .read(url, root.language)
        .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
      if (!page) continue;
      if (url !== root.url) {
        const [known] = await t.sql<{ status: string }[]>`select status from kit_sources where url = ${url}`;
        // A page a person took out of use stays out.
        if (known?.status === "withdrawn") continue;
        const id = await approveSource(
          t.sql,
          { url, title: page.title, trust: page.trust, license: page.license },
          { kind: "person", account: root.addedBy, basis: `below ${root.url}, given by a person` },
          job.tenantId,
        );
        if (id)
          await t.sql`insert into kit_topic_sources (topic_id, source_id, scope, root_id, added_by) values (${job.topicId}, ${id}, 'page', ${root.sourceId}, ${root.addedBy}) on conflict do nothing`;
      }
      pages.push({ url, title: page.title, headings: headingsOf(page.text) });
      if (page.own) markOwn(job, url);
      if (root.scope === "section" && depth < DEPTH && t.links) {
        const links = await t
          .links(url)
          .catch(debugIgnored("kits.page-links", "a page whose links can't be read adds none", []));
        const next = links.filter((link) => below(root.url, link) && !seen.has(link));
        queue.push(...next.map((link) => ({ url: link, depth: depth + 1 })));
      }
    }
  }
  job.state.given = pages;
  if (pages.length)
    await t.note(
      job,
      job.stage ?? "",
      `given sources: ${pages.length} page(s) from ${roots.length} source(s) a person gave`,
    );
  return pages;
}

/** The given pages that fit a question best (by its subject words in their titles and headings). */
export function pickGiven(pages: readonly GivenPage[], question: string, max = 4): string[] {
  if (pages.length <= max) return pages.map((p) => p.url);
  const words = subjectWords(question);
  return pages
    .map((p) => {
      const theirs = new Set(
        subjectWords(`${p.title ?? ""} ${p.headings.join(" ")} ${p.url.replace(/[/._-]+/g, " ")}`),
      );
      return { url: p.url, score: words.filter((w) => theirs.has(w)).length };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((p) => p.url);
}

/** What a person gave, as a step's prompt reads it: the pages' outline, and with `text` their words as far as they fit. */
export async function givenMaterial(t: ResearchTools, job: JobRow, language: string, text = false): Promise<string> {
  const pages = await ensureGiven(t, job);
  if (!pages.length) return "";
  const only = await sourcesOnly(t.sql, job.topicId);
  const outline = pages
    .map((p) => `- ${p.title ?? p.url} (${p.url})${p.headings.length ? `: ${p.headings.join("; ")}` : ""}`)
    .join("\n");
  const head = [
    `A person gave this course its material and answers for it${only ? "; build the course only from it, add nothing from other sources" : "; build the course from it first"}:`,
    outline,
  ].join("\n");
  if (!text) return head;
  const parts: string[] = [];
  let left = MATERIAL_CHARS;
  for (const p of pages) {
    if (left <= 0) break;
    const page = await t
      .read(p.url, language)
      .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
    if (!page) continue;
    const piece = page.text.slice(0, left);
    parts.push(frame("material", { url: p.url, title: p.title ?? "", own: page.own ? "yes" : null }, piece));
    left -= piece.length;
  }
  return `${head}\n\n${parts.join("\n\n")}`;
}
