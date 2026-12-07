/** Admits factory runs against the organisation’s plan and records purchased run credits. */
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { effectivePlan } from "./plans.js";

import { factoryRunsThisMonth, openCredits } from "./run-counts.js";
export { factoryRunsThisMonth, runCreditsLeft } from "./run-counts.js";

/**
 * Factory runs per plan (ADR 0413): the courses the course factory makes for an organisation in a
 * calendar month of its own zone (ADR 0535), from its team, its members and its automations. A run that failed or was
 * cancelled doesn't count. Beyond the plan's runs, packs bought as an add-on pay for more; a pack
 * is valid 12 months, and a run it paid for that failed gives its run back.
 */

/**
 * Whether the organisation may start one more run, and what pays for it: the plan, a pack, or
 * nothing (`unlimited` while the plan isn't published, as for every quota). Refuses when neither has a run left.
 */
export async function factoryRunFor(
  sql: Sql | Tx,
  tenantId: string,
): Promise<{ by: "plan" | "unlimited" } | { by: "credit"; creditId: string }> {
  const plan = await effectivePlan(sql, tenantId);
  const limit = plan.quotas.factoryRuns;
  if (!plan.published || limit === undefined) return { by: "unlimited" };
  if ((await factoryRunsThisMonth(sql, tenantId)) < limit) return { by: "plan" };
  const credit = (await openCredits(sql, tenantId)).find((c) => c.left > 0);
  if (credit) return { by: "credit", creditId: credit.id };
  throw new HttpError(
    409,
    "plan_quota_factory_runs",
    "the organisation's course factory runs for this month are used up; buy a pack of runs or upgrade the plan",
  );
}

/** Records that a pack paid for this run. */
export async function noteRunCredit(sql: Sql | Tx, jobId: string, creditId: string): Promise<void> {
  await sql`insert into organisation_run_credit_uses (job_id, credit_id) values (${jobId}, ${creditId}) on conflict do nothing`;
}

/** Runs from a pack (bought or given): valid 12 months. */
export async function addRunCredit(
  sql: Sql | Tx,
  input: { tenantId: string; runs: number; orderId?: string | null; note?: string },
): Promise<void> {
  await sql`insert into organisation_run_credits (tenant_id, runs, expires_at, order_id, note)
    values (${input.tenantId}, ${input.runs}, now() + interval '12 months', ${input.orderId ?? null}, ${input.note ?? ""})`;
}
