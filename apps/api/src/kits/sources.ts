/**
 * The source register and the module catalogue of the topic kits (ADR 0228). No knowledge is kept:
 * no page text, no quotes, no statements taken from pages. The register keeps where knowledge comes
 * from (the address, its licence and what that allows, whether it may be read, a hash of its text
 * to see a change); the catalogue keeps what an approved block teaches, in the platform's own words,
 * and what each of its statements rests on: a source, or a model's check. Pages are read again for
 * each piece of work. A later question like one a source answered reads that source first, and a
 * monthly check sees sources change, go, or reserve themselves, and looks for a source where a
 * statement rests on a model's check.
 */
import type {
  KitBlockBody,
  KitCatalogEntryView,
  KitSourceStatus,
  KitSourceUse,
  KitModuleProfile,
  KitSourceView,
  KitTopicSourcesView,
  SourceLicense,
  SourceTrust,
} from "@academy/contracts";
import { pruneFileTexts } from "./files.js";
import type { Sql } from "../db/client.js";
import { operationDay } from "../time/operation.js";
import { givenSources, sourcesOnly } from "./given.js";
import { CHECK_EVERY, RETRY_AFTER, GONE_AFTER, useOf, OPEN_LICENSES } from "./sources-terms.js";
import { approveSource, dropSource, subjectWords } from "./sources-register.js";
import { catalogMissing, pruneResearch } from "./sources-catalog.js";
import { scheduleVerify, scheduleScout } from "./sources-scout.js";
import { debugIgnored } from "../logging/ignored.js";

export { CHECK_EVERY, useOf, OPEN_LICENSES, type SourceTerms, licenceTerms } from "./sources-terms.js";
export {
  registerSources,
  approveSource,
  admitted,
  registerOwner,
  rememberSources,
  subjectWords,
  knownSources,
  claimBasis,
  moduleProfile,
} from "./sources-register.js";
export { catalogVersion, catalogMissing, pruneResearch } from "./sources-catalog.js";
export { scheduleVerify, startKitScout, scheduleScout } from "./sources-scout.js";

/** What the monthly check found out about a page. */
export type Inspected =
  | { ok: true; title: string | null; trust: SourceTrust; license: SourceLicense; hash: string }
  | { ok: false; reason: string };

/** The statements resting on a source go to a person: the source changed, went, or reserves itself now. */
async function flagStatements(sql: Sql, sourceId: string, note: string): Promise<void> {
  await sql`update kit_catalog_basis set status = 'review', note = ${note} where source_id = ${sourceId} and status = 'ok'`;
}

/** A person takes a source out of use; what rests on it goes to a person. */
export async function withdrawSource(sql: Sql, id: string): Promise<{ url: string } | null> {
  const [row] = await sql<
    { url: string }[]
  >`update kit_sources set status = 'withdrawn', note = 'taken out of use by a person' where id = ${id} returning url`;
  if (row) await flagStatements(sql, id, "a person took its source out of use: find another one");
  return row ?? null;
}

/**
 * Checks the sources that are due: whether they may still be read, what their licence allows now,
 * whether they changed. A pending source gets in or is deleted; one the check let in is withdrawn
 * when its use is no longer clearly allowed. A person's source stays (the person answers for it),
 * but what rests on it goes to a person when the source reserves itself.
 */
export async function checkDueSources(
  sql: Sql,
  inspect: (url: string) => Promise<Inspected>,
  limit = 20,
): Promise<number> {
  const due = await sql<DueSource[]>`
    select id, url, content_hash, failures, status, approval, basis from kit_sources
    -- The shared register only: an organisation's own entries are its responsibility (ADR 0245).
    -- Web pages only: a file entry is read in, never fetched (ADR 0404).
    where next_check_at <= now() and tenant_id is null and kind = 'web'
    order by next_check_at limit ${limit}
  `;
  // The day the notes name: the check is the platform's own run (ADR 0535, stage 1).
  const day = operationDay();
  for (const s of due) {
    const seen = await inspect(s.url).catch((): Inspected => ({ ok: false, reason: "failed" }));
    await checkSource(sql, s, seen, day);
  }
  return due.length;
}

/** A source due for its check, as the register holds it. */
interface DueSource {
  id: string;
  url: string;
  contentHash: string | null;
  failures: number;
  status: KitSourceStatus;
  approval: "check" | "person" | "contract" | null;
  basis: string | null;
}

/** One due source checked against what the inspection saw. */
async function checkSource(sql: Sql, s: DueSource, seen: Inspected, day: string): Promise<void> {
  const open = seen.ok && OPEN_LICENSES.includes(seen.license);
  const reserved = !seen.ok && (seen.reason === "robots" || seen.reason === "tdm_reserved");
  if (s.status === "pending") {
    if (open)
      await approveSource(
        sql,
        { url: s.url, title: seen.title, trust: seen.trust, license: seen.license },
        { kind: "check", basis: `licence ${seen.license}` },
      );
    else if (seen.ok || reserved || s.failures + 1 >= GONE_AFTER) {
      await dropSource(sql, s.id);
      return;
    } else {
      await sql`update kit_sources set failures = failures + 1, checked_at = now(), next_check_at = now() + ${RETRY_AFTER}::interval where id = ${s.id}`;
      return;
    }
  }
  if (seen.ok) {
    await readableNow(sql, s, seen, { open, day });
    return;
  }
  if (reserved) {
    await reservedNow(sql, s, seen.reason, day);
    return;
  }
  const gone = s.failures + 1 >= GONE_AFTER;
  await sql`
      update kit_sources set failures = failures + 1, status = ${gone ? "gone" : s.status}, checked_at = now(),
        next_check_at = now() + ${gone ? CHECK_EVERY : RETRY_AFTER}::interval
      where id = ${s.id}
    `;
  if (gone && s.status !== "gone")
    await flagStatements(sql, s.id, `the source can't be read any more (${seen.reason}, ${day}): find another one`);
}

/** A source that could be read: its licence and text as they are now; withdrawn or flagged where that matters. */
async function readableNow(
  sql: Sql,
  s: DueSource,
  seen: Extract<Inspected, { ok: true }>,
  { open, day }: { open: boolean; day: string },
): Promise<void> {
  const changed = s.contentHash !== null && s.contentHash !== seen.hash;
  // Let in by its licence: withdrawn when the licence no longer clearly allows use. Its site's terms, a person or a contract keep it.
  const withdraw = s.approval === "check" && !s.basis?.startsWith("terms ") && !open;
  const status = withdraw ? "withdrawn" : changed ? "changed" : "ok";
  await sql`
        update kit_sources set title = coalesce(${seen.title?.slice(0, 300) ?? null}, title), trust = ${seen.trust}, license = ${seen.license}, use = ${useOf(seen.license)},
          content_hash = ${seen.hash}, failures = 0, status = ${status}, checked_at = now(), note = null,
          changed_at = case when ${changed}::boolean then now() else changed_at end, next_check_at = now() + ${CHECK_EVERY}::interval
        where id = ${s.id}
      `;
  if (withdraw && s.status !== "withdrawn")
    await flagStatements(
      sql,
      s.id,
      `the source's licence no longer clearly allows use (${seen.license}, ${day}): find another one`,
    );
  else if (changed) await flagStatements(sql, s.id, `the source changed (${day}): check the statement against it`);
}

/**
 * A source that reserves itself now: a person's or a contract's stays and goes to the person; one the check let in
 * is withdrawn.
 */
async function reservedNow(sql: Sql, s: DueSource, reason: string, day: string): Promise<void> {
  if (s.approval === "person" || s.approval === "contract") {
    await sql`update kit_sources set note = ${`reserves itself now (${reason}, ${day}); a person let it in`}, checked_at = now(), next_check_at = now() + ${CHECK_EVERY}::interval where id = ${s.id}`;
    await flagStatements(
      sql,
      s.id,
      `the source reserves itself now (${reason}, ${day}): the person who let it in decides`,
    );
  } else {
    await sql`update kit_sources set status = 'withdrawn', checked_at = now(), next_check_at = now() + ${CHECK_EVERY}::interval where id = ${s.id}`;
    if (s.status !== "withdrawn")
      await flagStatements(
        sql,
        s.id,
        `the source may no longer be read (${reason}, ${day}): find another one before the next update`,
      );
  }
}

/** Runs the register's upkeep every few minutes where the factory runs. */
export class KitSourceChecker {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly deps: {
      sql: Sql;
      inspect: (url: string) => Promise<Inspected>;
      /** What verify and scout jobs may spend a month (ADR 0228, 0231): config.commons, read on each round (the console's, operator/settings.ts). */
      budgets: { verifyMonthlyEur: number; scoutMonthlyEur: number };
      log: { error: (o: object, m: string) => void };
      everyMs?: number;
    },
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.tick(), this.deps.everyMs ?? 10 * 60_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<void> {
    const { sql } = this.deps;
    for (const [name, step] of [
      ["catalogue", () => catalogMissing(sql)],
      ["prune", () => pruneResearch(sql)],
      // Text of the platform's files licensed for analysis only, once their topics are approved (ADR 0404).
      ["files", () => pruneFileTexts(sql)],
      ["sources", () => checkDueSources(sql, this.deps.inspect)],
      ["verify", () => scheduleVerify(sql, this.deps.budgets.verifyMonthlyEur)],
      ["scout", () => scheduleScout(sql, this.deps.budgets.scoutMonthlyEur)],
    ] as const) {
      try {
        await step();
      } catch (err) {
        this.deps.log.error({ err, step: name }, "kit source register upkeep failed");
      }
    }
  }
}

// ── Views ──

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The sources a topic used (its research and its approved blocks) and its catalogue entries. */
export async function topicSources(sql: Sql, topicId: string): Promise<KitTopicSourcesView> {
  const [topic] = await sql<
    { key: string }[]
  >`select kit_topic_key(tenant_id, key) as key from kit_topics where id = ${topicId}`;
  if (!topic) return { given: [], sourcesOnly: false, scoutedAt: null, sources: [], catalog: [] };
  const key = topic.key;
  const sources = await sql<
    (Omit<KitSourceView, "approvedAt" | "checkedAt" | "changedAt" | "nextCheckAt"> & {
      approvedAt: Date | null;
      checkedAt: Date | null;
      changedAt: Date | null;
      nextCheckAt: Date;
    })[]
  >`
    select s.id, s.url, s.host, s.title, s.summary, s.trust, s.license, s.use, s.status, s.approval, a.name as approved_by, s.approved_at, s.basis, s.rights, s.duties, s.cautions, s.terms_url, s.note,
      s.checked_at, s.changed_at, s.next_check_at,
      coalesce((select array_agg(q.question order by q.created_at) from kit_source_questions q where q.source_id = s.id and q.topic_key = ${key}), '{}') as questions,
      (select count(*)::int from kit_catalog_basis b join kit_catalog c on c.id = b.entry_id where b.source_id = s.id and c.topic_key = ${key}) as statements
    from kit_sources s left join accounts a on a.id = s.approved_by
    where exists (select 1 from kit_source_questions q where q.source_id = s.id and q.topic_key = ${key})
       or exists (select 1 from kit_topic_sources g where g.source_id = s.id and g.topic_id = ${topicId})
       or exists (select 1 from kit_catalog_basis b join kit_catalog c on c.id = b.entry_id where b.source_id = s.id and c.topic_key = ${key})
       or exists (select 1 from kit_catalog c, jsonb_array_elements(c.material) m where c.topic_key = ${key} and m->>'url' = s.url)
    order by (s.status = 'ok'), s.host, s.url
    limit 500
  `;
  const catalog = await catalogOf(sql, key);
  return {
    given: await givenSources(sql, topicId),
    sourcesOnly: await sourcesOnly(sql, topicId),
    scoutedAt: iso(
      (await sql<{ scoutedAt: Date | null }[]>`select scouted_at from kit_topics where id = ${topicId}`)[0]
        ?.scoutedAt ?? null,
    ),
    sources: sources.map((s) => ({
      ...s,
      approvedAt: iso(s.approvedAt),
      checkedAt: iso(s.checkedAt),
      changedAt: iso(s.changedAt),
      nextCheckAt: s.nextCheckAt.toISOString(),
    })),
    catalog,
  };
}

/** The topic's catalogue entries with what each statement rests on and what each material allows. */
async function catalogOf(sql: Sql, key: string): Promise<KitCatalogEntryView[]> {
  const entries = await sql<
    {
      id: string;
      blockKey: string | null;
      versionId: string | null;
      topicKey: string;
      topicTitle: string;
      moduleTitle: string | null;
      title: string;
      teaches: string;
      language: string;
      material: { url: string; use: "text" | "code" | "both" | "understood" }[];
      body: KitBlockBody | null;
      profile: KitModuleProfile | null;
      updatedAt: Date;
    }[]
  >`
    select c.id, b.key as block_key, c.version_id, c.topic_key, c.topic_title, c.module_title, c.title, c.teaches, c.language, c.material, v.body, c.profile, c.updated_at
    from kit_catalog c left join kit_blocks b on b.id = c.block_id left join kit_block_versions v on v.id = c.version_id
    where c.topic_key = ${key}
    order by c.module_title nulls last, c.title
  `;
  const basis = entries.length
    ? await sql<
        {
          entryId: string;
          claimKey: string;
          claimKind: string;
          basis: "source" | "model";
          url: string | null;
          status: "ok" | "review";
          note: string | null;
          checkedAt: Date | null;
          nextCheckAt: Date | null;
        }[]
      >`
        select b.entry_id, b.claim_key, b.claim_kind, b.basis, s.url, b.status, b.note, b.checked_at, b.next_check_at
        from kit_catalog_basis b left join kit_sources s on s.id = b.source_id
        where b.entry_id = any(${entries.map((e) => e.id)}::uuid[])
        order by b.claim_key
      `
    : [];
  const allows = new Map<string, KitSourceUse>();
  const urls = [...new Set(entries.flatMap((e) => e.material.map((m) => m.url)))];
  if (urls.length)
    for (const r of await sql<
      { url: string; use: KitSourceUse; checkedAt: Date | null }[]
    >`select url, use, checked_at from kit_sources where url = any(${urls}::text[])`)
      if (r.checkedAt) allows.set(r.url, r.use);
  return entries.map((e) => ({
    id: e.id,
    blockKey: e.blockKey,
    versionId: e.versionId,
    topicKey: e.topicKey,
    topicTitle: e.topicTitle,
    moduleTitle: e.moduleTitle,
    title: e.title,
    teaches: e.teaches,
    language: e.language,
    material: e.material.map((m) => ({ ...m, allows: allows.get(m.url) ?? null })),
    profile: e.profile,
    basis: basis
      .filter((b) => b.entryId === e.id)
      .map((b) => ({
        claimKey: b.claimKey,
        claimKind: b.claimKind,
        sentence: e.body?.claims.find((c) => c.key === b.claimKey)?.sentence ?? null,
        basis: b.basis,
        url: b.url,
        status: b.status,
        note: b.note,
        checkedAt: iso(b.checkedAt),
        nextCheckAt: iso(b.nextCheckAt),
      })),
    updatedAt: e.updatedAt.toISOString(),
  }));
}

/**
 * Passages of the shared register's pages on a question (ADR 0253), for the companion's placement:
 * sources let in whose title, summary or answered questions share its words, read now; the passages
 * that share most of them. Nothing of them is kept.
 */
export async function registerPassages(
  sql: Sql,
  read: (
    url: string,
  ) => Promise<{ url: string; title: string | null; passages: { heading: string; text: string }[] } | null>,
  q: string,
  opts: { pages?: number; limit?: number } = {},
): Promise<{ url: string; title: string | null; text: string }[]> {
  const want = subjectWords(q);
  if (!want.length) return [];
  const query = want.join(" | ");
  const sources = await sql<{ url: string; title: string | null }[]>`
    select s.url, s.title from kit_sources s
    where s.tenant_id is null and s.kind = 'web' and s.status in ('ok', 'changed')
      and (to_tsvector('simple', coalesce(s.title, '') || ' ' || coalesce(s.summary, '')) @@ to_tsquery('simple', ${query})
        or exists (select 1 from kit_source_questions qq where qq.source_id = s.id and qq.tsv @@ to_tsquery('simple', ${query})))
    order by s.checked_at desc nulls last limit ${opts.pages ?? 3}
  `;
  const words = new Set(want);
  const found: { url: string; title: string | null; text: string; score: number }[] = [];
  for (const s of sources) {
    const page = await read(s.url).catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
    for (const p of page?.passages ?? []) {
      const theirs = new Set(subjectWords(`${p.heading} ${p.text}`));
      found.push({
        url: page!.url,
        title: page!.title ?? s.title,
        text: p.text,
        score: [...words].filter((w) => theirs.has(w)).length,
      });
    }
  }
  return found
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 6)
    .map(({ score: _s, ...f }) => f);
}
