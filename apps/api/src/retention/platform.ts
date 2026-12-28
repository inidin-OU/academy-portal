import type postgres from "postgres";
import type { Sql } from "../db/client.js";
import { consoleHas } from "../db/console-schema.js";
import { now } from "../time/clock.js";
import { operationDailyRun } from "../time/operation.js";
import { mailLogStep } from "./mail-log.js";
import { opsEventsStep } from "./ops-events.js";
import { forecastAccounting, sweepAccounting } from "./platform-accounting.js";
import { forecastInactive, sweepInactive } from "./platform-inactive.js";
import {
  deleteInBatches,
  forecastDated,
  retentionPlan,
  type Forecast,
  type PlatformRetentionDeps,
  type SweptKind,
} from "./platform-plan.js";
import { forecastTickets, platformAiUsage, sweepOutages, sweepTickets } from "./platform-records.js";

/**
 * Retention periods for the platform's own data (ADR 0324). The plan is a table (`platform_retention_plan`): one row per kind, with its period,
 * from when it counts and what happens then. Once a day after 03:00 platform time the sweep carries out the
 * kinds it is responsible for (`done_by = 'sweep'`) and records the run with counts only, and with
 * what is due next, which the admin console shows:
 *
 * - inactive free accounts: 24 months without signing in, an email 30 days before, then erased like a
 *   deletion by the person (memberships, account, files; the organisations are told). Signing in
 *   takes the notice back. Organisations' own accounts, the platform's team, a running Pro
 *   subscription and a restriction the person asked for (Art. 18) keep an account;
 * - accounting records: seven years after the end of their financial year (applicable accounting requirements
 *   § 12), the payments ledger, the marketplace's invoices, payouts and entries, the platform's own
 *   orders and subscriptions, and the locked accounting archive; then deleted. An erased
 *   organisation's plan, add-on and order rows ten years, with no person in them;
 * - the records of AI calls the platform served (13 months), the platform queue's support tickets
 *   three years after closing with their attachments, declarations to cancel or withdraw after three
 *   years;
 * - the console's error events, reduced to their counts after 90 days (ops-events.ts, ADR 0667), and its mail log,
 *   deleted after 30 days (mail-log.ts, ADR 0668).
 *
 * The organisations' retention (engine.ts, ADR 0057) is theirs and stays as it is. Server logs,
 * backups, companion conversations and the erasure of accounts are kept by others; the plan lists
 * them so the console shows the whole picture.
 */

// What other modules and the tests take from here: the parts now live in platform-*.ts.
export { ORGANISATION_BILLING_MONTHS } from "./platform-accounting.js";
export { eraseInactiveAccount } from "./platform-inactive.js";
export {
  retentionPlan,
  SWEPT_KINDS,
  type Forecast,
  type PlanRow,
  type PlatformRetentionDeps,
  type SweptKind,
} from "./platform-plan.js";
export { sweepOutages } from "./platform-records.js";

/**
 * Takes the platform's day for its scheduled retention run, once it is past 03:00 on that day, the platform's day
 * and time (ADR 0535, stage 1). Null before 03:00 and when another worker took the day already.
 */
export async function claimRetentionDay(sql: Sql, at: Date = now()): Promise<{ id: string } | null> {
  const due = operationDailyRun(3, at);
  if (!due.due) return null;
  const [row] = await sql<{ id: string }[]>`
    insert into platform_retention_runs (day) values (${due.day}::date) on conflict (day) do nothing returning id`;
  return row ?? null;
}

/**
 * One run of the platform's retention. Scheduled: at most once per day, after 03:00, the platform's day and
 * time (ADR 0535, stage 1: the run is the platform's own; 03:00 Paris is 01:00Z in summer, 02:00Z in winter; a second
 * worker finds the day taken and does nothing). `manual`: at once, as a run of its own (tests, an
 * operator). Each kind runs on its own: one failing doesn't stop the others; it is named in the
 * run's `failed`. Returns the counts, or null when no run was due.
 */
export async function runPlatformRetention(
  deps: PlatformRetentionDeps,
  opts: { manual?: boolean } = {},
): Promise<Record<string, number> | null> {
  const { sql } = deps;
  const run = opts.manual
    ? (await sql<{ id: string }[]>`insert into platform_retention_runs default values returning id`)[0]
    : await claimRetentionDay(sql);
  if (!run) return null;
  const plan = new Map((await retentionPlan(sql)).map((p) => [p.kind, p]));
  const counts: Record<string, number> = {};
  const forecast: Record<string, Forecast> = {};
  const failed: string[] = [];
  const months = (kind: SweptKind) => {
    const p = plan.get(kind);
    return p && p.doneBy === "sweep" && p.periodMonths ? p.periodMonths : null;
  };
  const step = async (kind: SweptKind, fn: (m: number) => Promise<void>) => {
    const m = months(kind);
    if (m === null) return;
    try {
      await fn(m);
    } catch (err) {
      failed.push(kind);
      deps.log.error({ err, kind }, "the platform's retention failed for a kind");
    }
  };

  await step("inactive_accounts", async (m) => {
    const notice = plan.get("inactive_accounts")!.noticeDays ?? 30;
    const r = await sweepInactive(deps, m, notice);
    counts.inactive_accounts = r.erased;
    counts.inactive_accounts_notified = r.notified;
    forecast.inactive_accounts = await forecastInactive(sql, m, notice);
  });
  await step("accounting_records", async (m) => {
    counts.accounting_records = await sweepAccounting(sql, m);
    forecast.accounting_records = await forecastAccounting(sql, m);
  });
  await step("ai_usage", async (m) => {
    counts.ai_usage = await deleteInBatches(
      sql,
      "ai_usage",
      (limit) =>
        sql`select id from ai_usage where created_at < now() - make_interval(months => ${m}) and ${platformAiUsage(sql)} limit ${limit}`,
    );
    forecast.ai_usage = await forecastDated(sql, m, "ai_usage", sql`created_at`, platformAiUsage(sql));
    // The total outages of the platform's AI chains (ADR 0547), in the console's log: kept as long as the records of
    // the calls, counted from a minute's last failure. Not there without the console's schema.
    if (await consoleHas(sql, "ai_outages")) counts.ai_outages = await sweepOutages(sql, m);
  });
  await step("support_tickets", async (m) => {
    counts.support_tickets = await sweepTickets(deps, m);
    forecast.support_tickets = await forecastTickets(sql, m);
  });
  await step("declarations", async (m) => {
    counts.declarations = await deleteInBatches(
      sql,
      "premium_terminations",
      (limit) =>
        sql`select id from premium_terminations where received_at < now() - make_interval(months => ${m}) limit ${limit}`,
    );
    forecast.declarations = await forecastDated(sql, m, "premium_terminations", sql`received_at`, sql`true`);
  });
  // The console's error events (ADR 0667): after 90 days without them, only their counts stay.
  await opsEventsStep(sql, plan.get("ops_events"), { counts, failed }, deps.log);
  // The console's mail log (ADR 0668): every line goes after 30 days.
  await mailLogStep(sql, plan.get("mail_log"), { counts, failed }, deps.log);

  await sql`update platform_retention_runs set finished_at = now(), counts = ${sql.json(counts)},
    forecast = ${sql.json(forecast as unknown as postgres.JSONValue)}, failed = ${failed} where id = ${run.id}`;
  // The runs themselves: two years are plenty to see what went.
  await sql`delete from platform_retention_runs where started_at < now() - interval '25 months'`;
  deps.log.info?.({ counts, failed }, "platform retention");
  return counts;
}
