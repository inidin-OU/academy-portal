/** Registering, approving and remembering sources, the subject words, known sources and a module's profile. */
import type {
  KitBlockBody,
  KitCheckResult,
  KitResearchSource,
  KitSourceStatus,
  KitModuleProfile,
} from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { CHECK_EVERY, useOf, hostOf, trustOf, SourceTerms, licenceTerms } from "./sources-terms.js";

/**
 * Addresses already used before they could be checked (approved blocks from before ADR 0228, the
 * research before the register): kept as pending, never used, until the first check lets them in or
 * deletes them. Their ids by address.
 */
export async function registerSources(
  sql: Sql,
  sources: readonly { url: string; title?: string | null; trust?: string | null }[],
  owner: string | null = null,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const s of sources) {
    const host = hostOf(s.url);
    if (!host || ids.has(s.url)) continue;
    const [row] = await sql<{ id: string }[]>`
      insert into kit_sources (url, host, title, trust, tenant_id)
      values (${s.url}, ${host}, ${s.title?.slice(0, 300) || null}, ${trustOf(s.trust)}, ${owner})
      ${onUrl(sql, owner)} do update set title = coalesce(kit_sources.title, excluded.title),
        trust = case when kit_sources.trust = 'unknown' then excluded.trust else kit_sources.trust end
      returning id
    `;
    ids.set(s.url, row!.id);
  }
  return ids;
}

/**
 * Lets a source in: by the check (its licence clearly allows use) or by a person who confirms the
 * rights and answers for it. A person's approval stands over the check's.
 */
export async function approveSource(
  sql: Sql,
  page: { url: string; title?: string | null; trust?: string | null; license?: string | null },
  by: {
    kind: "check" | "person" | "contract" | "internal";
    account?: string | null;
    basis: string;
    terms?: SourceTerms | null;
  },
  owner: string | null = null,
): Promise<string | null> {
  const host = hostOf(page.url);
  if (!host) return null;
  const license = page.license && page.license !== "unknown" ? page.license : "unknown";
  const terms = by.terms ?? licenceTerms(license);
  const [row] = await sql<{ id: string }[]>`
    insert into kit_sources (url, host, title, trust, license, use, status, approval, approved_by, approved_at, basis, rights, duties, cautions, terms_url, next_check_at, tenant_id)
    values (${page.url}, ${host}, ${page.title?.slice(0, 300) || null}, ${trustOf(page.trust)}, ${license}, ${useOf(license)}, 'ok', ${by.kind}, ${by.account ?? null}, now(),
      ${by.basis.slice(0, 1000)}, ${terms?.rights.slice(0, 1000) ?? null}, ${(terms?.duties ?? []).map((d) => d.slice(0, 500)).slice(0, 10)}::text[], ${terms?.cautions?.slice(0, 1000) ?? null},
      ${terms?.termsUrl ?? null}, now() + ${CHECK_EVERY}::interval, ${owner})
    ${onUrl(sql, owner)} do update set
      title = coalesce(kit_sources.title, excluded.title),
      trust = case when excluded.trust <> 'unknown' then excluded.trust else kit_sources.trust end,
      license = case when excluded.license <> 'unknown' then excluded.license else kit_sources.license end,
      use = case when excluded.license <> 'unknown' then excluded.use else kit_sources.use end,
      status = case when kit_sources.status = 'changed' then 'changed' else 'ok' end,
      approval = case when kit_sources.approval = 'person' and excluded.approval = 'check' then 'person' else excluded.approval end,
      approved_by = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.approved_by else excluded.approved_by end,
      approved_at = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.approved_at else now() end,
      basis = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.basis else excluded.basis end,
      rights = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.rights else coalesce(excluded.rights, kit_sources.rights) end,
      duties = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.duties else excluded.duties end,
      cautions = case when kit_sources.approval = 'person' and excluded.approval = 'check' then kit_sources.cautions else excluded.cautions end,
      terms_url = coalesce(excluded.terms_url, kit_sources.terms_url),
      note = null
    returning id
  `;
  return row!.id;
}

/** A pending source the check doesn't let in: deleted; what rested on it waits for another source. */
export async function dropSource(sql: Sql, id: string): Promise<void> {
  await sql`
    update kit_catalog_basis set basis = 'model', source_id = null, status = 'ok', next_check_at = now(),
      note = 'its source was not clearly allowed and is not kept: looking for another'
    where source_id = ${id}
  `;
  await sql`delete from kit_sources where id = ${id}`;
}

/**
 * Whether the factory may use a source: only what is in the register and let in (ADR 0228); for an
 * organisation also what it let in itself (ADR 0245).
 */
export async function admitted(sql: Sql, url: string, owner: string | null = null): Promise<boolean> {
  const rows = await sql<
    { status: KitSourceStatus }[]
  >`select status from kit_sources where url = ${url} and (tenant_id is null or tenant_id = ${owner})`;
  return rows.some((r) => r.status === "ok" || r.status === "changed");
}

/** Who a topic's entries in the register belong to: an organisation's internal path keeps its own, every other path the shared register (ADR 0245). */
export async function registerOwner(sql: Sql, topicId: string): Promise<string | null> {
  const [t] = await sql<
    { tenantId: string | null; workPath: string }[]
  >`select tenant_id, work_path from kit_topics where id = ${topicId}`;
  return t?.workPath === "org_internal" ? t.tenantId : null;
}

/** The conflict target for an address: the shared register's, or an owner's own entries. */
export const onUrl = (sql: Sql, owner: string | null) =>
  owner
    ? sql`on conflict (tenant_id, url) where tenant_id is not null`
    : sql`on conflict (url) where tenant_id is null`;

/** A research answer's sources into the register, with the question they answered. */
export async function rememberSources(
  sql: Sql,
  topicId: string,
  stage: string,
  question: string,
  sources: readonly KitResearchSource[],
): Promise<void> {
  if (!sources.length) return;
  const [topic] = await sql<
    { key: string; tenantId: string | null }[]
  >`select kit_topic_key(tenant_id, key) as key, tenant_id from kit_topics where id = ${topicId}`;
  if (!topic) return;
  // What is the organisation's own entry already (its documents, ADR 0402) stays its own, never the shared register's.
  const own = topic.tenantId
    ? new Map(
        (
          await sql<
            { url: string; id: string }[]
          >`select url, id from kit_sources where tenant_id = ${topic.tenantId} and url = any(${sources.map((s) => s.url)}::text[])`
        ).map((r) => [r.url, r.id]),
      )
    : new Map<string, string>();
  const ids = await registerSources(
    sql,
    sources.filter((s) => !own.has(s.url)),
    await registerOwner(sql, topicId),
  );
  for (const [url, id] of own) ids.set(url, id);
  for (const id of ids.values()) {
    await sql`
      insert into kit_source_questions (source_id, question, topic_key, stage) values (${id}, ${question.slice(0, 2000)}, ${topic.key}, ${stage})
      on conflict do nothing
    `;
  }
}

// Words that say nothing about what a question is on (its frame, not its subject).
export const FRAME = new Set(
  "this that these those with from what which when where does have will would should could there their about into than then also only been being more most such some your statement correct official source says said dies diese dieser dieses einer eines einem welche welcher welches wird werden wurde sind oder auch nicht noch nach über unter quelle aussage richtig offizielle".split(
    " ",
  ),
);

/** The words that carry a question's subject, as a search finds them. */
export function subjectWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  return [...new Set(words.filter((w) => !FRAME.has(w)))].slice(0, 16);
}

/**
 * Sources that answered a question like this one before: at least half of its subject words in
 * the earlier question, the topic's own first. Read before any search (ADR 0228).
 */
export async function knownSources(
  sql: Sql,
  question: string,
  topicId: string,
  max = 3,
  owner: string | null = null,
): Promise<string[]> {
  const words = subjectWords(question);
  if (words.length < 2) return [];
  const rows = await sql<{ url: string; question: string; same: boolean }[]>`
    select s.url, q.question, q.topic_key = (select kit_topic_key(tenant_id, key) from kit_topics where id = ${topicId}) as same
    from kit_source_questions q join kit_sources s on s.id = q.source_id
    where q.tsv @@ to_tsquery('simple', ${words.join(" | ")}) and s.status in ('ok', 'changed') and (s.tenant_id is null or s.tenant_id = ${owner})
    order by q.created_at desc limit 200
  `;
  const scored = new Map<string, number>();
  for (const r of rows) {
    const theirs = new Set(subjectWords(r.question));
    const share = words.filter((w) => theirs.has(w)).length / words.length;
    if (share < 0.5) continue;
    const score = share + (r.same ? 0.1 : 0);
    if (score > (scored.get(r.url) ?? 0)) scored.set(r.url, score);
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([url]) => url);
}

/**
 * What a claim of an approved block rests on, from its claims check: a source (its address) or a
 * model's consensus. Checks made before ADR 0228 say it in their note only.
 */
export function claimBasis(
  result: KitCheckResult | undefined,
  claim: { sourceUrl?: string },
): { basis: "source" | "model"; url: string | null } | null {
  if (!result?.passed) return null;
  if (result.basis)
    return { basis: result.basis, url: result.basis === "source" ? (result.url ?? claim.sourceUrl ?? null) : null };
  const named = /^source (?:found by research: )?(\S+?)(?::? \(|: "|:? |$)/.exec(result.note ?? "");
  if (named?.[1] && hostOf(named[1])) return { basis: "source", url: named[1] };
  return { basis: "model", url: null };
}

/**
 * A block's profile for the catalogue (ADR 0247): its competencies with their role, what they need
 * first that the block doesn't teach itself, its minutes, and how it is practised.
 */
export async function moduleProfile(sql: Sql, blockId: string, body: KitBlockBody): Promise<KitModuleProfile> {
  const [block] = await sql<{ minutes: number; labLanguage: string | null }[]>`
    select b.minutes, t.lab_language from kit_blocks b join kit_topics t on t.id = b.topic_id where b.id = ${blockId}
  `;
  const competencies = await sql<KitModuleProfile["competencies"]>`
    select c.key, c.title, c.level, bc.role, c.observable, c.evidence
    from kit_block_competencies bc join kit_competencies c on c.id = bc.competency_id
    where bc.block_id = ${blockId} order by c.position
  `;
  const requires = await sql<KitModuleProfile["requires"]>`
    select distinct r.key, r.title, r.position from kit_block_competencies bc
    join kit_competency_requires q on q.competency_id = bc.competency_id join kit_competencies r on r.id = q.requires_id
    where bc.block_id = ${blockId} and r.id not in (select competency_id from kit_block_competencies where block_id = ${blockId})
    order by r.position
  `;
  return {
    minutes: block?.minutes ?? 0,
    competencies: [...competencies],
    requires: requires.map((r) => ({ key: r.key, title: r.title })),
    practice: {
      examples: body.examples.length,
      exercises: body.exercises.length,
      choice: body.questions.filter((q) => q.kind === "choice").length,
      scenario: body.questions.filter((q) => q.kind === "scenario").length,
      flashcards: body.flashcards.length,
      runs: !!block?.labLanguage && body.examples.length + body.exercises.length > 0,
      labLanguage: block?.labLanguage ?? null,
    },
  };
}
