/** Cataloguing a version's sources and pruning research that is no longer needed. */
import type { KitBlockBody } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { StoredChecks } from "./rules.js";
import { CHECK_EVERY } from "./sources-terms.js";
import { registerSources, registerOwner, claimBasis, moduleProfile } from "./sources-register.js";

/**
 * An approved base version into the catalogue: what its block teaches and what each statement
 * rests on. A new version of the block replaces its entry. Statements resting on a model's check
 * are due for a source search a month later.
 */
export async function catalogVersion(sql: Sql, versionId: string): Promise<void> {
  const [v] = await sql<
    {
      id: string;
      blockId: string;
      status: string;
      variant: string;
      language: string;
      body: KitBlockBody;
      checks: StoredChecks;
      title: string;
      topicId: string;
      topicKey: string;
      tenantId: string | null;
      topicTitle: string;
      moduleTitle: string | null;
    }[]
  >`
    select v.id, v.block_id, v.status, v.variant, v.language, v.body, v.checks, b.title, t.id as topic_id, kit_topic_key(t.tenant_id, t.key) as topic_key, t.tenant_id, t.title as topic_title,
      (select m.title from kit_module_blocks mb join kit_modules m on m.id = mb.module_id where mb.block_id = b.id order by m.position limit 1) as module_title
    from kit_block_versions v join kit_blocks b on b.id = v.block_id join kit_topics t on t.id = b.topic_id
    where v.id = ${versionId}
  `;
  if (!v || v.status !== "approved" || v.variant !== "base") return;
  const results = new Map((v.checks.claims?.results ?? []).map((r) => [r.key, r]));
  const bases = v.body.claims.map((c) => ({ c, b: claimBasis(results.get(c.key), c) }));
  const ids = await registerSources(
    sql,
    [
      ...v.body.sources.map((s) => ({ url: s.url, title: s.title })),
      ...bases.flatMap((x) => (x.b?.url ? [{ url: x.b.url }] : [])),
    ],
    await registerOwner(sql, v.topicId),
  );
  const material = v.body.sources.filter((s) => ids.has(s.url)).map((s) => ({ url: s.url, use: s.use }));
  const profile = await moduleProfile(sql, v.blockId, v.body);
  await sql.begin(async (tx) => {
    const [entry] = await tx<{ id: string }[]>`
      insert into kit_catalog (block_id, version_id, topic_key, topic_title, module_title, title, teaches, language, material, tenant_id, profile)
      values (${v.blockId}, ${v.id}, ${v.topicKey}, ${v.topicTitle}, ${v.moduleTitle}, ${v.title}, ${v.body.objectives.join("\n")}, ${v.language}, ${tx.json(material as never)}, ${v.tenantId}, ${tx.json(profile as never)})
      on conflict (block_id) do update set version_id = excluded.version_id, topic_key = excluded.topic_key, topic_title = excluded.topic_title,
        module_title = excluded.module_title, title = excluded.title, teaches = excluded.teaches, language = excluded.language, material = excluded.material,
        profile = excluded.profile, updated_at = now()
      returning id
    `;
    await tx`delete from kit_catalog_basis where entry_id = ${entry!.id}`;
    for (const { c, b } of bases) {
      if (!b) continue;
      const sourceId = b.url ? (ids.get(b.url) ?? null) : null;
      const basis = sourceId ? "source" : "model";
      await tx`
        insert into kit_catalog_basis (entry_id, claim_key, claim_kind, basis, source_id, checked_at, next_check_at)
        values (${entry!.id}, ${c.key}, ${c.kind}, ${basis}, ${sourceId}, now(), ${basis === "model" ? tx`now() + ${CHECK_EVERY}::interval` : null})
      `;
    }
  });
}

/** Approved base versions the catalogue doesn't have yet (approved before ADR 0228, or approved while the catalogue failed). */
export async function catalogMissing(sql: Sql, limit = 20): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    select l.id from (
      select distinct on (v.block_id) v.id, v.block_id from kit_block_versions v
      where v.status = 'approved' and v.variant = 'base' order by v.block_id, v.content_version desc
    ) l
    left join kit_catalog c on c.block_id = l.block_id
    where c.version_id is distinct from l.id or c.profile is null
    limit ${limit}
  `;
  for (const r of rows) await catalogVersion(sql, r.id);
  return rows.length;
}

/**
 * Once every block of a topic is approved and no job works on it, its research keeps the question
 * and the sources' addresses only: answers, quotes and what the steps showed of them are deleted.
 * Finished jobs drop the pages they read at once.
 */
export async function pruneResearch(sql: Sql): Promise<number> {
  await sql`update kit_jobs set state = state - 'sources' where status in ('done', 'failed', 'cancelled') and state ? 'sources'`;
  const topics = await sql<{ id: string }[]>`
    select t.id from kit_topics t
    where exists (select 1 from kit_blocks b where b.topic_id = t.id)
      and not exists (select 1 from kit_blocks b where b.topic_id = t.id and not exists (select 1 from kit_block_versions v where v.block_id = b.id and v.status = 'approved'))
      and not exists (select 1 from kit_jobs j where j.topic_id = t.id and j.status in ('queued', 'running', 'waiting'))
      and (exists (select 1 from kit_research r where r.topic_id = t.id and r.pruned_at is null)
        or exists (select 1 from kit_jobs j where j.topic_id = t.id and (j.state ? 'shown' or j.state ? 'checkResearch')))
  `;
  if (!topics.length) return 0;
  const ids = topics.map((t) => t.id);
  const pruned = await sql`
    update kit_research r set answer = null, pruned_at = now(),
      sources = (select coalesce(jsonb_agg(jsonb_build_object('url', s->>'url', 'title', s->'title', 'trust', s->>'trust', 'quote', '')), '[]'::jsonb) from jsonb_array_elements(r.sources) s)
    where r.topic_id = any(${ids}::uuid[]) and r.pruned_at is null
  `;
  await sql`update kit_jobs set state = state - 'shown' - 'checkResearch' where topic_id = any(${ids}::uuid[]) and (state ? 'shown' or state ? 'checkResearch')`;
  return pruned.count;
}
