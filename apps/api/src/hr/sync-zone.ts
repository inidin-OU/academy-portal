import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { isKnownZone } from "../time/valid-zone.js";
import { zoneOfTenant } from "../time/zones.js";

/**
 * The zone an HR connection's daily run counts in (ADR 0535, stage 2: the organisation starts it): the one chosen, a
 * zone the database knows; none chosen, the organisation's own zone as it is now. A connection keeps the zone it was
 * saved with; a later change of the organisation's zone doesn't move it.
 */
export async function hrSyncZone(sql: Sql, tenantId: string, chosen: string | undefined): Promise<string> {
  const zone = chosen?.trim();
  if (!zone) return zoneOfTenant(sql, tenantId);
  if (!(await isKnownZone(sql, zone)))
    throw new HttpError(400, "hr_timezone_invalid", "Choose a valid IANA time zone.");
  return zone;
}
