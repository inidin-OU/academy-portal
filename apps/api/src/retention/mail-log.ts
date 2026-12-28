/**
 * The retention of the admin console's mail log (ADR 0668, the console's ADR 0050 and migration 0055): one line per
 * message the platform tried to send, the recipient's domain only, kept 30 days after the send and then deleted. The
 * console's function `platform.mail_log_sweep` does it; the platform's daily sweep calls it, with the period of the
 * retention plan's row `mail_log`, else the 30 days.
 */
import type { Sql } from "../db/client.js";
import type { PlanRow } from "./platform-plan.js";

/** How many days a line of the mail log is kept, where the plan has no row. */
export const MAIL_LOG_DAYS = 30;

/** The days the plan's row gives (a sweep's period in days), else the 30 days. */
export const mailLogDays = (row: PlanRow | undefined): number =>
  row?.doneBy === "sweep" && row.periodDays ? row.periodDays : MAIL_LOG_DAYS;

/** Deletes the lines older than `days`; how many went. Nothing without the console's mail log. */
export async function sweepMailLog(sql: Sql, days: number): Promise<number> {
  const [there] = await sql<{ yes: boolean }[]>`
    select to_regprocedure('platform.mail_log_sweep(integer)') is not null as yes`;
  if (!there?.yes) return 0;
  const [row] = await sql<{ deleted: number | null }[]>`select platform.mail_log_sweep(${days}::int) as deleted`;
  return row?.deleted ?? 0;
}

/** The daily run's step for the mail log: its count, or its name among the failed kinds. */
export async function mailLogStep(
  sql: Sql,
  row: PlanRow | undefined,
  run: { counts: Record<string, number>; failed: string[] },
  log: { error(obj: unknown, msg?: string): void },
): Promise<void> {
  try {
    run.counts.mail_log = await sweepMailLog(sql, mailLogDays(row));
  } catch (err) {
    run.failed.push("mail_log");
    log.error({ err, kind: "mail_log" }, "the platform's retention failed for a kind");
  }
}
