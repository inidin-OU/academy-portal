import type { Sql, Tx } from "../db/client.js";
import { isIanaZone, platformTimeZone } from "./platform-zone.js";

/**
 * Whose zone a calendar boundary counts in (ADR 0535): whoever initiates the action decides it.
 * - operation: the platform's own processes (maintenance, clean-up runs, its own counters and costs):
 *   the platform zone, PLATFORM_TIME_ZONE;
 * - customer: what an organisation or a person uses, has run for it or has as a deadline: their zone;
 * - company: what the company behind the platform issues (invoices, numbering, payouts, seller, DAC7 and DSA
 *   reports): its seat's zone, UTC.
 */
export type Stage = "operation" | "customer" | "company";

/** The zone of the company behind the platform. Set COMPANY_TIME_ZONE for the operator; defaults to UTC. */
export const COMPANY_TIME_ZONE = process.env.COMPANY_TIME_ZONE || "UTC";
if (!isIanaZone(COMPANY_TIME_ZONE)) throw new Error("COMPANY_TIME_ZONE must be an IANA time zone");

/** The zone of a stage; a customer's boundary needs the customer's zone (zoneOfPerson, zoneOfTenant). */
export function zoneOf(stage: Stage, customerZone?: string | null): string {
  if (stage === "operation") return platformTimeZone();
  if (stage === "company") return COMPANY_TIME_ZONE;
  if (!customerZone) throw new Error("a customer's boundary needs the customer's zone");
  return customerZone;
}

/**
 * A person's effective zone (ADR 0535, point 5): the one they chose, else the one their device last reported,
 * else their active organisation's, else the platform's. A value that isn't an IANA zone is skipped.
 */
export function effectiveZone(z: {
  chosen?: string | null;
  detected?: string | null;
  tenant?: string | null;
  platform?: string;
}): string {
  for (const zone of [z.chosen, z.detected, z.tenant]) if (zone && isIanaZone(zone)) return zone;
  return z.platform ?? platformTimeZone();
}

/** A person's zones as their profile shows them (ADR 0535, point 5). */
export interface PersonZones {
  /** The zone the person chose; null: automatic. */
  chosen: string | null;
  /** The zone their device last reported. */
  detected: string | null;
  /** The zone of the organisation the session is in; null outside one. */
  organisation: string | null;
  /** The zone their times and their own deadlines count in. */
  effective: string;
}

/** A person's zones from their account row and the organisation's zone. */
export function personZones(
  account: { timeZone?: string | null; detectedTimeZone?: string | null } | null,
  organisation: string | null,
): PersonZones {
  const chosen = account?.timeZone ?? null;
  const detected = account?.detectedTimeZone ?? null;
  return { chosen, detected, organisation, effective: effectiveZone({ chosen, detected, tenant: organisation }) };
}

/** An organisation's zone as a customer (ADR 0535, stage 2): its plan month, its deadlines. */
export async function zoneOfTenant(sql: Sql | Tx, tenantId: string): Promise<string> {
  const [row] = await sql<{ timeZone: string }[]>`select time_zone from tenants where id = ${tenantId}`;
  return row?.timeZone ?? platformTimeZone();
}

/**
 * A person's effective zone: chosen, else their device's, else the organisation's (the one given, else their
 * account's own organisation for staff), else the platform's.
 */
export async function zoneOfPerson(sql: Sql | Tx, accountId: string, tenantId?: string | null): Promise<string> {
  const [row] = await sql<{ timeZone: string | null; detectedTimeZone: string | null; tenantZone: string | null }[]>`
    select a.time_zone, a.detected_time_zone, t.time_zone as tenant_zone
    from accounts a left join tenants t on t.id = coalesce(${tenantId ?? null}::uuid, a.tenant_id)
    where a.id = ${accountId}`;
  return personZones(row ?? null, row?.tenantZone ?? null).effective;
}
