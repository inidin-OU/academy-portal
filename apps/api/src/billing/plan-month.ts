/** The billing month and explicit reporting periods used to count quota consumption. */
import type { Sql, Tx } from "../db/client.js";
import { now } from "../time/clock.js";
import { tenantPeriod, type TenantPeriod } from "../time/customer.js";

/**
 * The organisation's plan month (ADR 0535, stage 2: it buys the plan): the month of `at` in the organisation's zone, as
 * a half-open range [start, next) and its first day as the key of `organisation_usage.month`. Pass the key as
 * `${month.key}::date`, never a `Date`: postgres.js sends a `Date` as `timestamptz`, and Postgres turns it into a
 * date, or compares a date with it, in the session's zone (ADR 0518).
 */
export const planMonth = (sql: Sql | Tx, tenantId: string, at: Date = now()): Promise<TenantPeriod> =>
  tenantPeriod(sql, tenantId, "month", at);

/** A range given by the caller, else the organisation's plan month. */
export async function rangeOrPlanMonth(
  sql: Sql | Tx,
  tenantId: string,
  from?: Date,
  to?: Date,
): Promise<{ from: Date; to: Date }> {
  if (from && to) return { from, to };
  const month = await planMonth(sql, tenantId);
  return { from: month.start, to: month.next };
}
