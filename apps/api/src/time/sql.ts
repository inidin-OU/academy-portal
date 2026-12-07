import type postgres from "postgres";
import type { Sql, Tx } from "../db/client.js";
import type { Period, PeriodKind } from "./calendar.js";

type Q = Sql | Tx;
type Fragment = postgres.PendingQuery<postgres.Row[]>;

/**
 * SQL that names its zone (ADR 0535): the database session's zone never decides a calendar boundary. Columns
 * are given by name (`created_at`, `t.created_at`) and quoted as identifiers.
 */

/** The calendar day of an instant column in `zone`, as a date: `(col at time zone zone)::date`. */
export const localDaySql = (sql: Q, column: string, zone: string): Fragment =>
  sql`(${sql(column)} at time zone ${zone})::date`;

/** The first day of the period of `kind` an instant column falls in, in `zone`, as a date (a bucket's key). */
export const bucketSql = (sql: Q, kind: PeriodKind, column: string, zone: string): Fragment =>
  sql`(date_trunc(${kind}, ${sql(column)}, ${zone}) at time zone ${zone})::date`;

/** The start of the current period of `kind` in `zone`, an instant: `date_trunc(kind, now(), zone)`. */
export const periodStartSql = (sql: Q, kind: PeriodKind, zone: string): Fragment =>
  sql`date_trunc(${kind}, now(), ${zone})`;

/** An instant column within a period (calendar.ts periodOf): `col >= start and col < next`, half open. */
export const inPeriodSql = (sql: Q, column: string, period: Pick<Period, "start" | "next">): Fragment =>
  sql`${sql(column)} >= ${period.start} and ${sql(column)} < ${period.next}`;
