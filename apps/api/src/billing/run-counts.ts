/** Counts factory runs and outstanding packs for quota decisions and usage reports. */
import type { Sql, Tx } from "../db/client.js";
import { rangeOrPlanMonth } from "./plan-month.js";

/** The states of a run that doesn't count (once misnamed COUNTED). */
const NOT_COUNTED = ["failed", "cancelled"];

/** Runs in the organisation's plan month (or the range given) that the plan pays for (not those a pack paid for). */
export async function factoryRunsThisMonth(sql: Sql | Tx, tenantId: string, start?: Date, end?: Date): Promise<number> {
  const { from, to } = await rangeOrPlanMonth(sql, tenantId, start, end);
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from kit_jobs j join kit_topics t on t.id = j.topic_id
    where j.kind = 'order' and t.tenant_id = ${tenantId} and j.created_at >= ${from} and j.created_at < ${to}
      and not (j.status = any(${NOT_COUNTED})) and not exists (select 1 from organisation_run_credit_uses u where u.job_id = j.id)`;
  return r?.n ?? 0;
}

/** Packs with runs left, oldest expiry first: each with how many it still has. */
export async function openCredits(sql: Sql | Tx, tenantId: string): Promise<{ id: string; left: number }[]> {
  return sql<{ id: string; left: number }[]>`
    select c.id, (c.runs - (select count(*) from organisation_run_credit_uses u join kit_jobs j on j.id = u.job_id
      where u.credit_id = c.id and not (j.status = any(${NOT_COUNTED}))))::int as left
    from organisation_run_credits c where c.tenant_id = ${tenantId} and c.expires_at > now()
    order by c.expires_at, c.created_at`;
}

/** Number of runs available across the organisation’s unexpired packs. */
export async function runCreditsLeft(sql: Sql | Tx, tenantId: string): Promise<number> {
  return (await openCredits(sql, tenantId)).reduce((n, c) => n + Math.max(0, c.left), 0);
}
