/** What checking and scouting cost this month, and scheduling them. */
import type { Sql } from "../db/client.js";
import { operationPeriod } from "../time/operation.js";
import { inPeriodSql } from "../time/sql.js";
import { HttpError, notFound } from "../errors.js";
import { CHECK_EVERY } from "./sources-terms.js";

/** What the platform's verify or scout jobs cost this month: the platform's month (ADR 0535, stage 1). */
export async function spentThisMonth(sql: Sql, kind: "verify" | "scout"): Promise<number> {
  const [spent] = await sql<{ eur: string }[]>`
    select coalesce(sum(j.cost_eur), 0) as eur from kit_jobs j join kit_topics t on t.id = j.topic_id
    where j.kind = ${kind} and ${inPeriodSql(sql, "j.created_at", operationPeriod("month"))} and t.tenant_id is null`;
  return Number(spent!.eur);
}

/**
 * Starts a verify job for each topic with statements due that rest on a model's check, within the
 * month's budget for them (verify jobs of the calendar month together).
 */
export async function scheduleVerify(sql: Sql, monthlyEur: number): Promise<string[]> {
  // The platform's topics on the platform's budget (ADR 0245).
  const left = monthlyEur - (await spentThisMonth(sql, "verify"));
  if (left < 0.05) return [];
  const topics = await sql<{ id: string }[]>`
    select distinct t.id from kit_catalog_basis b join kit_catalog c on c.id = b.entry_id join kit_topics t on kit_topic_key(t.tenant_id, t.key) = c.topic_key
    where b.basis = 'model' and b.next_check_at <= now() and t.tenant_id is null
      and not exists (select 1 from kit_jobs j where j.topic_id = t.id and j.kind = 'verify' and j.status in ('queued', 'running', 'waiting'))
    limit 5
  `;
  const started: string[] = [];
  for (const t of topics) {
    const cap = Math.min(1, left);
    const [job] = await sql<{ id: string }[]>`
      insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise) values (${t.id}, 'verify', 'verify', '{}'::jsonb, ${cap}, false) returning id
    `;
    started.push(job!.id);
  }
  return started;
}

/**
 * Starts a scout job (ADR 0231) for a topic now; refused while one works on it. A topic built only
 * from its given sources isn't scouted.
 */
export async function startKitScout(sql: Sql, topicId: string, costCap: number, by: string | null): Promise<string> {
  const [topic] = await sql<{ sourcesOnly: boolean }[]>`select sources_only from kit_topics where id = ${topicId}`;
  if (!topic) throw notFound("topic");
  if (topic.sourcesOnly) throw new HttpError(409, "kit_sources_only", "the topic is built only from its given sources");
  const [busy] =
    await sql`select 1 from kit_jobs where topic_id = ${topicId} and kind = 'scout' and status in ('queued', 'running', 'waiting')`;
  if (busy) throw new HttpError(409, "kit_job_running", "the source agent scouts this topic already");
  const [job] = await sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, created_by) values (${topicId}, 'scout', 'scout', '{}'::jsonb, ${costCap}, false, ${by}) returning id
  `;
  return job!.id;
}

/**
 * Starts a scout job for a topic not scouted for a month (one at a time), within the month's budget
 * for them: topics with a design or blocks, not archived, not built only from given sources.
 */
export async function scheduleScout(sql: Sql, monthlyEur: number): Promise<string | null> {
  const left = monthlyEur - (await spentThisMonth(sql, "scout"));
  if (left < 0.05) return null;
  const [busy] = await sql`select 1 from kit_jobs where kind = 'scout' and status in ('queued', 'running', 'waiting')`;
  if (busy) return null;
  const [topic] = await sql<{ id: string }[]>`
    select t.id from kit_topics t
    where t.archived_at is null and not t.sources_only and t.tenant_id is null and (t.scouted_at is null or t.scouted_at < now() - ${CHECK_EVERY}::interval)
      and (t.plan is not null or exists (select 1 from kit_blocks b where b.topic_id = t.id))
    order by t.scouted_at nulls first, t.updated_at desc
    limit 1
  `;
  if (!topic) return null;
  return startKitScout(sql, topic.id, Math.min(1, left), null);
}
