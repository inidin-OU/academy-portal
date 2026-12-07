import type postgres from "postgres";
import type { Sql, Tx } from "../db/client.js";
import { localDay, localTimeOn, localWeekday, periodOf, type Day, type Period, type PeriodKind } from "./calendar.js";
import { now } from "./clock.js";
import { platformTimeZone } from "./platform-zone.js";
import { zoneOfTenant } from "./zones.js";

type Fragment = postgres.PendingQuery<postgres.Row[]>;

/**
 * Stage 2 of ADR 0535 for an organisation: what it uses, has run for it or has as a deadline counts in its own zone
 * (`tenants.time_zone`). It buys the plan, so its plan month is its month, not the platform's or UTC's.
 */

/** An organisation's period: its zone and the half-open range [start, next) holding `at`. */
export interface TenantPeriod extends Period {
  zone: string;
}

/** The organisation's period of `kind` that holds `at` (now by default). */
export async function tenantPeriod(
  sql: Sql | Tx,
  tenantId: string,
  kind: PeriodKind,
  at: Date = now(),
): Promise<TenantPeriod> {
  const zone = await zoneOfTenant(sql, tenantId);
  return { ...periodOf(kind, zone, at), zone };
}

/** The same for a zone already read (a sweep that selected `time_zone` with its organisations). */
export function periodIn(zone: string, kind: PeriodKind, at: Date = now()): TenantPeriod {
  return { ...periodOf(kind, zone, at), zone };
}

/** The organisation's calendar day of `at` (now by default), "YYYY-MM-DD", and its zone. */
export async function tenantDay(
  sql: Sql | Tx,
  tenantId: string,
  at: Date = now(),
): Promise<{ day: Day; zone: string }> {
  const zone = await zoneOfTenant(sql, tenantId);
  return { day: localDay(zone, at), zone };
}

/**
 * SQL: the zone of the organisation a statement counts for, inside the same statement (no round trip of its own, for
 * hot paths such as the AI budget): the one given, else the transaction's own (`withTenant`, `app.tenant_id`); the
 * platform zone when neither is visible, so a boundary never turns null.
 */
export const tenantZoneSql = (sql: Sql | Tx, tenantId?: string | null): Fragment =>
  sql`coalesce((select time_zone from tenants where id = ${
    tenantId ? sql`${tenantId}::uuid` : sql`nullif(current_setting('app.tenant_id', true), '')::uuid`
  }), ${platformTimeZone()})`;

/**
 * SQL: the zone of the organisation a column names, row by row (`t.tenant_id`), for a statement over many
 * organisations; the platform zone when the row is not visible.
 */
export const tenantZoneOfSql = (sql: Sql | Tx, idColumn: string): Fragment =>
  sql`coalesce((select z.time_zone from tenants z where z.id = ${sql(idColumn)}), ${platformTimeZone()})`;

/** The organisation's Monday ("YYYY-MM-DD") when `at` is Monday from 08:00 on in `zone`, else null: weekly digests. */
export function mondayMorning(zone: string, at: Date): Day | null {
  const day = localDay(zone, at);
  return localWeekday(zone, at) === 1 && at.getTime() >= localTimeOn(zone, day, 8).getTime() ? day : null;
}

/**
 * SQL: whether `at` is Monday from 08:00 on in the zone of the organisation a column names: when its weekly digests go
 * out (ADR 0535, stage 2: the organisation's week, no mail at night).
 */
export const mondayMorningSql = (sql: Sql | Tx, idColumn: string, at: Date): Fragment =>
  sql`(extract(isodow from ${at}::timestamptz at time zone ${tenantZoneOfSql(sql, idColumn)}) = 1
    and extract(hour from ${at}::timestamptz at time zone ${tenantZoneOfSql(sql, idColumn)}) >= 8)`;

/** SQL: the organisation's calendar day of `at` (now by default), as a date. */
export const tenantDaySql = (sql: Sql | Tx, tenantId?: string | null, at: Date = now()): Fragment =>
  sql`(${at}::timestamptz at time zone ${tenantZoneSql(sql, tenantId)})::date`;

/** SQL: the start of the organisation's period of `kind` that holds `at` (now by default), an instant. */
export const tenantPeriodStartSql = (
  sql: Sql | Tx,
  kind: PeriodKind,
  tenantId?: string | null,
  at: Date = now(),
): Fragment => sql`date_trunc(${kind}, ${at}::timestamptz, ${tenantZoneSql(sql, tenantId)})`;

/**
 * When an organisation's AI budget day starts again: the start of its next day, and a few minutes on, so queued
 * work over the budget waits for it (ADR 0535, R9).
 */
export async function nextTenantDay(sql: Sql | Tx, tenantId: string, minutes = 5): Promise<Date> {
  const day = await tenantPeriod(sql, tenantId, "day");
  return new Date(day.next.getTime() + minutes * 60_000);
}
