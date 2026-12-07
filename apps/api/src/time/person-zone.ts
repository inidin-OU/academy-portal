import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { isKnownZone } from "./valid-zone.js";
import { personZones, type PersonZones } from "./zones.js";

/**
 * The zone a person chooses for their account (ADR 0535, addendum Z2): an IANA name, or null for automatic (the
 * device's). Nothing happens without an account or when none is given.
 */
export async function setPersonZone(tx: Sql | Tx, accountId: string | null, zone: string | null | undefined) {
  if (!accountId || zone === undefined) return;
  if (zone !== null && !(await isKnownZone(tx, zone)))
    throw new HttpError(400, "time_zone_invalid", "Choose a valid IANA time zone.");
  await tx`update accounts set time_zone = ${zone} where id = ${accountId}`;
}

/** A person's zones for their account page: their account's and the zone of the organisation the session is in. */
export async function zonesOf(
  sql: Sql | Tx,
  account: { timeZone?: string | null; detectedTimeZone?: string | null } | null,
  tenantId: string | null,
): Promise<PersonZones> {
  const [t] = tenantId ? await sql<{ timeZone: string }[]>`select time_zone from tenants where id = ${tenantId}` : [];
  return personZones(account, t?.timeZone ?? null);
}

/**
 * The effective zones of people by their user ids (a membership each): chosen, else their device's, else their
 * organisation's, else the platform's. Read as the table owner: accounts are not visible inside a tenant transaction.
 */
export async function zonesOfUsers(sql: Sql, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const rows = await sql<
    { id: string; timeZone: string | null; detectedTimeZone: string | null; tenantZone: string | null }[]
  >`
    select u.id, a.time_zone, a.detected_time_zone, t.time_zone as tenant_zone
    from users u left join accounts a on a.id = u.account_id left join tenants t on t.id = u.tenant_id
    where u.id = any(${userIds}::uuid[])`;
  return new Map(rows.map((r) => [r.id, personZones(r, r.tenantZone).effective]));
}
