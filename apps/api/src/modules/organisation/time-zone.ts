import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { isKnownZone } from "../../time/valid-zone.js";

/**
 * Sets the organisation's time zone (ADR 0535, stage 2): its plan month and its deadlines count in it from then
 * on. A change moves the running month once, which the settings say before saving; the audit log keeps both zones.
 */
export async function setOrganisationZone(tx: Tx, tenantId: string, actorId: string, zone?: string): Promise<void> {
  if (zone === undefined) return;
  if (!(await isKnownZone(tx, zone))) throw new HttpError(400, "time_zone_invalid", "Choose a valid IANA time zone.");
  const [old] = await tx<{ timeZone: string }[]>`select time_zone from tenants where id = ${tenantId} for update`;
  if (!old || old.timeZone === zone) return;
  await tx`update tenants set time_zone = ${zone} where id = ${tenantId}`;
  await audit(tx, {
    tenantId,
    actorId,
    action: "organisation.time_zone_changed",
    details: { from: old.timeZone, to: zone },
  });
}
