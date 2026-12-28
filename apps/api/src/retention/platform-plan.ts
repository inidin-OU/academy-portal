/**
 * The platform's retention (ADR 0324), the parts every kind uses: the kinds the sweep runs, the limits of one run, the
 * plan's rows, what is due, the deletion in batches and the forecast of rows dated by a column.
 */
import type postgres from "postgres";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import type { EraseDeps } from "../compliance/erase.js";
import { COMPANY_TIME_ZONE } from "../time/zones.js";

/** The kinds of the plan the daily sweep carries out by their months (the others have rows of their own or are others'). */
export const SWEPT_KINDS = [
  "inactive_accounts",
  "accounting_records",
  "ai_usage",
  "support_tickets",
  "declarations",
] as const;
/** One of the kinds the sweep carries out by their months. */
export type SweptKind = (typeof SWEPT_KINDS)[number];

/** How much one run does at most per kind; the next day's run goes on. */
export const BATCH = 1000;
/** How many batches of one kind a run deletes at most. */
export const MAX_BATCHES = 50;
/** How many inactive accounts a run erases at most. */
export const MAX_ERASURES = 50;
/** How many inactive accounts a run mails at most. */
export const MAX_NOTICES = 500;
// zone: company – the company's records: their periods end with its business year, in its zone
/** The zone the company's records count their years in. */
export const ZONE = COMPANY_TIME_ZONE;

/** One row of the plan: a kind with its period, from when it counts, what happens then and who does it. */
export interface PlanRow {
  kind: string;
  position: number;
  periodHours: number | null;
  periodDays: number | null;
  periodMonths: number | null;
  countedFrom: string | null;
  noticeDays: number | null;
  action: string;
  doneBy: string;
}

/** What is due of a kind: now, within 30 days, and the earliest moment anything goes. */
export interface Forecast {
  dueNow: number;
  within30Days: number;
  nextAt: string | null;
  /** Inactive accounts: mailed and waiting for their date. */
  notified?: number;
  /** Inactive accounts: to be mailed within 30 days. */
  toNotify30Days?: number;
}

/** What the sweep needs: the erasure's dependencies, the mailer, the settings and a logger. */
export type PlatformRetentionDeps = EraseDeps & {
  mailer: Mailer;
  config: Config;
  log: {
    info?(obj: unknown, msg?: string): void;
    warn(obj: unknown, msg?: string): void;
    error(obj: unknown, msg?: string): void;
  };
};

/** A connection or a transaction. */
export type Db = Sql | Tx;
/** A piece of SQL. */
export type Fragment = postgres.PendingQuery<postgres.Row[]>;

/** The plan's rows in their order. */
export async function retentionPlan(sql: Db): Promise<PlanRow[]> {
  return sql<
    PlanRow[]
  >`select kind, position, period_hours, period_days, period_months, counted_from, notice_days, action, done_by
    from platform_retention_plan order by position`;
}

/** Deletes in batches of ids the fragment selects (column `id`), at most MAX_BATCHES of them. */
export async function deleteInBatches(sql: Sql, table: string, ids: (limit: number) => Fragment): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const done = await sql`delete from ${sql(table)} where id in (${ids(BATCH)})`;
    total += done.count;
    if (done.count < BATCH) break;
  }
  return total;
}

/** Due now, within 30 days, and the earliest moment, for rows dated by `at` that go `months` later. */
export async function forecastDated(
  sql: Sql,
  months: number,
  table: string,
  at: Fragment,
  where: Fragment,
): Promise<Forecast> {
  const period = sql`make_interval(months => ${months})`;
  const [row] = await sql<{ due: number; soon: number; next: Date | null }[]>`
    select count(*) filter (where ${at} < now() - ${period})::int as due,
      count(*) filter (where ${at} < now() + interval '30 days' - ${period})::int as soon,
      min(${at}) + ${period} as next
    from ${sql(table)} where ${where}`;
  return { dueNow: row!.due, within30Days: row!.soon, nextAt: row!.next?.toISOString() ?? null };
}
