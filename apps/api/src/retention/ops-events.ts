/**
 * The retention of the admin console's error events (ADR 0667): errors and
 * warnings are kept 90 days after their kind was last seen; then only the counts stay (the kind, its component, code
 * and place in the code, how often and when), and every sample, message, stack, request, job, organisation and server
 * goes. The console's function `platform.ops_events_sweep` does it (its migration 0054); the platform's daily sweep
 * calls it, with the period of the retention plan's row `ops_events`, else the 90 days.
 */
import type { Sql } from "../db/client.js";
import type { PlanRow } from "./platform-plan.js";

/** How many days the details of an error's kind are kept after it was last seen, where the plan has no row. */
export const OPS_EVENTS_DAYS = 90;

/** The days the plan's row gives (a sweep's period in days), else the 90 days. */
export const opsEventDays = (row: PlanRow | undefined): number =>
  row?.doneBy === "sweep" && row.periodDays ? row.periodDays : OPS_EVENTS_DAYS;

/** Reduces the kinds not seen for `days` to their counts; how many it reduced. Nothing without the console's store. */
export async function sweepOpsEvents(sql: Sql, days: number): Promise<number> {
  const [there] = await sql<{ yes: boolean }[]>`
    select to_regprocedure('platform.ops_events_sweep(integer)') is not null as yes`;
  if (!there?.yes) return 0;
  const [row] = await sql<{ reduced: number | null }[]>`select platform.ops_events_sweep(${days}::int) as reduced`;
  return row?.reduced ?? 0;
}

/** The daily run's step for the error events: its count, or its name among the failed kinds. */
export async function opsEventsStep(
  sql: Sql,
  row: PlanRow | undefined,
  run: { counts: Record<string, number>; failed: string[] },
  log: { error(obj: unknown, msg?: string): void },
): Promise<void> {
  try {
    run.counts.ops_events = await sweepOpsEvents(sql, opsEventDays(row));
  } catch (err) {
    run.failed.push("ops_events");
    log.error({ err, kind: "ops_events" }, "the platform's retention failed for a kind");
  }
}
