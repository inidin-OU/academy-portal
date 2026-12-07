import type { Sql, Tx } from "../db/client.js";
import type postgres from "postgres";
import { memberZoneSql, userZoneSql } from "./deadlines.js";
import { platformTimeZone } from "./platform-zone.js";
import { zoneOfPerson, zoneOfTenant } from "./zones.js";

export { memberZoneSql, userZoneSql };

/**
 * The zone a mail to a member of an organisation names its days and times in (ADR 0535 addendum Z6): theirs, chosen,
 * else their device's, else their organisation's, else the platform's. Read with the owner's connection.
 */
export async function zoneOfUser(sql: Sql | Tx, userId: string): Promise<string> {
  const [row] = await sql<
    { zone: string }[]
  >`select ${userZoneSql(sql, "u.id")} as zone from users u where u.id = ${userId}`;
  return row?.zone ?? platformTimeZone();
}

/** A day a mail names, in the recipient's zone and language. */
export const mailDayIn = (at: Date, locale: string | null | undefined, zone: string): string =>
  at.toLocaleDateString(locale ?? "en", { dateStyle: "long", timeZone: zone });

/** A day and a time a mail names, in the recipient's zone and language, with the zone's name: "… 14:00 (Europe/Paris)". */
export const mailTimeIn = (at: Date, locale: string | null | undefined, zone: string): string =>
  `${at.toLocaleString(locale ?? "en", { dateStyle: "long", timeStyle: "short", timeZone: zone })} (${zone})`;

/**
 * SQL: the zone of the account in column `column` (such as `accounts.id`): chosen, else its device's, else its own
 * organisation's, else the platform's. For mails to accounts, read with the owner's connection.
 */
export const accountZoneSql = (sql: Sql | Tx, column: string): postgres.PendingQuery<postgres.Row[]> =>
  sql`coalesce((select coalesce(za.time_zone, za.detected_time_zone, zt.time_zone) from accounts za
    left join tenants zt on zt.id = za.tenant_id where za.id = ${sql(column)}), ${platformTimeZone()})`;

/**
 * The zone a mail to someone who reported content names its days in: theirs when they have an account, else the zone
 * of whoever handles the notice (the organisation, else the platform).
 */
export async function zoneOfReporter(
  sql: Sql | Tx,
  accountId: string | null,
  tenantId: string | null,
): Promise<string> {
  if (accountId) return zoneOfPerson(sql, accountId);
  return tenantId ? zoneOfTenant(sql, tenantId) : platformTimeZone();
}

/** The zone of the person a support job acts on: a member's, else an account's, else the platform's. */
export async function zoneOfMember(sql: Sql | Tx, userId: string | null, accountId: string | null): Promise<string> {
  if (userId) return zoneOfUser(sql, userId);
  return accountId ? zoneOfPerson(sql, accountId) : platformTimeZone();
}
