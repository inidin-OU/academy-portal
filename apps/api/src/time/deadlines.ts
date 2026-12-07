import type postgres from "postgres";
import type { Sql, Tx } from "../db/client.js";
import { now } from "./clock.js";
import { platformTimeZone } from "./platform-zone.js";

type Fragment = postgres.PendingQuery<postgres.Row[]>;

/**
 * A learner's deadlines (ADR 0535, W2, addendum Z4b): a deadline given as a date alone ends at 24:00 of that day in
 * the learner's own zone, so two learners of one class in Tokyo and New York have it at two instants. The zone is the
 * member's effective one, read inside the organisation's transaction through `member_time_zone` (migration 0542),
 * which gives the zone alone; the platform's stands in where it gives none.
 */

/** SQL: the effective zone of the member whose user id `user` gives (a column such as `m.user_id`, or a value). */
export const memberZoneSql = (sql: Sql | Tx, user: Fragment): Fragment =>
  sql`coalesce(member_time_zone(${user}), ${platformTimeZone()})`;

/**
 * SQL: the same for a statement of the platform's own (the owner's connection, no organisation's transaction), which
 * may read `accounts` itself: the member of the user id column `column`, row by row.
 */
export const userZoneSql = (sql: Sql | Tx, column: string): Fragment =>
  sql`coalesce((select coalesce(za.time_zone, za.detected_time_zone, zt.time_zone) from users zu
    join tenants zt on zt.id = zu.tenant_id left join accounts za on za.id = zu.account_id
    where zu.id = ${sql(column)}), ${platformTimeZone()})`;

/** SQL: the end of a calendar day (`day`, a date) in the member's zone: the first instant of the next day there. */
export const memberDayEndSql = (sql: Sql | Tx, day: Fragment, user: Fragment): Fragment =>
  sql`(((${day})::date + 1)::timestamp at time zone ${memberZoneSql(sql, user)})`;

/**
 * SQL: a deadline on a calendar day (`day`, a date) for the member: the last millisecond before 24:00 of it in their
 * zone. Shown in any zone it still names that day's end; past it the deadline has passed.
 */
export const memberDeadlineSql = (sql: Sql | Tx, day: Fragment, user: Fragment): Fragment =>
  sql`(${memberDayEndSql(sql, day, user)} - interval '1 millisecond')`;

/** SQL: the start of a calendar day (`day`, a date) in the member's zone. */
export const memberDayStartSql = (sql: Sql | Tx, day: Fragment, user: Fragment): Fragment =>
  sql`(((${day})::date)::timestamp at time zone ${memberZoneSql(sql, user)})`;

/** SQL: the member's calendar day of `at` (now by default), as a date. */
export const memberTodaySql = (sql: Sql | Tx, user: Fragment, at: Date = now()): Fragment =>
  sql`(${at}::timestamptz at time zone ${memberZoneSql(sql, user)})::date`;

/** SQL: the member's calendar day of an instant column, as a date. */
export const memberDayOfSql = (sql: Sql | Tx, column: string, user: Fragment): Fragment =>
  sql`(${sql(column)} at time zone ${memberZoneSql(sql, user)})::date`;

/**
 * SQL: a deadline of a row for the member: its instant (`due_at`, given as one) or the end of its day (`due_on`) in
 * the member's zone; null without either. `table` is the row's alias.
 */
export const memberDueSql = (sql: Sql | Tx, table: string, user: Fragment): Fragment =>
  sql`coalesce(${sql(`${table}.due_at`)}, ${memberDeadlineSql(sql, sql`${sql(`${table}.due_on`)}`, user)})`;

/**
 * SQL: `days` calendar days after the member's today, to the end of that day in their zone: a deadline "within N
 * days" runs until 24:00 of the Nth day where they are, never to an hour of the day it was set.
 */
export const memberDaysAheadSql = (sql: Sql | Tx, days: Fragment, user: Fragment, at: Date = now()): Fragment =>
  memberDeadlineSql(sql, sql`${memberTodaySql(sql, user, at)} + (${days})::int`, user);

/**
 * SQL: `months` calendar months after a member's day (a date), to the end of that day in their zone; past the last
 * day of a shorter month it is that month's last day (31 January + 1 month = 28 or 29 February), as Postgres adds.
 */
export const memberMonthsAheadSql = (sql: Sql | Tx, day: Fragment, months: Fragment, user: Fragment): Fragment =>
  memberDeadlineSql(sql, sql`((${day})::date + make_interval(months => (${months})::int))::date`, user);

/** The member's calendar day of `at` (now by default), "YYYY-MM-DD": their today, for a check of a date they enter. */
export async function memberToday(tx: Tx, userId: string, at: Date = now()): Promise<string> {
  const [r] = await tx<{ day: string }[]>`select ${memberTodaySql(tx, tx`${userId}::uuid`, at)}::text as day`;
  return r!.day;
}

/** Until when a completion at `completedAt` is valid: the end of the day `months` later, both in the member's zone. */
export async function memberValidUntil(tx: Tx, userId: string, completedAt: Date, months: number): Promise<Date> {
  const user = tx`${userId}::uuid`;
  const day = tx`(${completedAt}::timestamptz at time zone ${memberZoneSql(tx, user)})::date`;
  const [r] = await tx<{ until: Date }[]>`select ${memberMonthsAheadSql(tx, day, tx`${months}`, user)} as until`;
  return r!.until;
}
