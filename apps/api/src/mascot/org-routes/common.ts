/**
 * What every part of an organisation's own mascot shares: the stored row, a change of the set, the errors, and who
 * may choose and change the mascot. Its own part so the route parts never import the registrar.
 */
import { can, type OrganisationMascot, type Role } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { planIncludes } from "../../billing/plans.js";
import { audit } from "../../compliance/audit.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { operatorSettings } from "../../operator/operator.js";
import type { Manifest, Pending, StoredFile } from "../own-set.js";

export type Row = {
  name: string;
  spokenName: string;
  manifest: Manifest | null;
  version: string | null;
  pendingManifest: Pending | null;
  pendingVersion: string | null;
  rightsAt: Date | null;
  updatedAt: Date;
};

/** A change of the set: a slot or a speech loop with its new files, or removed, or new alt texts, or the text about the figure. */
export type Change = (
  m: Manifest,
  name: string,
) => { manifest: Manifest; fresh: StoredFile[]; slots?: string[]; speech?: string[] };

export const singleInstance = () =>
  new HttpError(
    409,
    "mascot_single_instance",
    "in a single instance the mascot is the operator's, set in the admin console",
  );
export const noFeature = () =>
  new HttpError(409, "plan_feature_missing", "the organisation's plan doesn't include its own mascot");
export const noSet = () => new HttpError(409, "mascot_none", "save a name and a spoken name first");

/** The organisation's choice of mascot: operator and neutral for its administrators, its own set for its global administrators only. */
export async function setOrganisationMascot(tx: Tx, sql: Sql, user: Claims, choice: OrganisationMascot): Promise<void> {
  const tenantId = user.tid;
  if ((await operatorSettings(sql)).operationMode === "single") throw singleInstance();
  const [old] = await tx<
    { mascot: OrganisationMascot }[]
  >`select mascot from tenants where id = ${tenantId} for update`;
  if (!old || old.mascot === choice) return;
  if (choice === "own") {
    await globalAdmin(tx, user);
    if (!(await planIncludes(tx, tenantId, "own_mascot"))) throw noFeature();
  }
  await tx`update tenants set mascot = ${choice} where id = ${tenantId}`;
  await audit(tx, {
    tenantId,
    actorId: user.sub,
    action: "organisation.mascot_changed",
    details: { from: old.mascot, to: choice },
  });
}

/** The person is the organisation's global administrator today, in the portal itself (not an access token). */
export async function globalAdmin(tx: Tx, user: Claims): Promise<void> {
  if (user.via || !can(user, "grantRoles")) throw ownOnly();
  const [u] = await tx<{ roles: Role[]; external: boolean }[]>`
    select roles, external from users where id = ${user.sub} and erased_at is null and suspended_at is null for share`;
  if (!u || u.external || !can(u, "grantRoles")) throw ownOnly();
}
export const ownOnly = () =>
  new HttpError(403, "global_admin_only", "only the organisation's global administrators change its own mascot");
