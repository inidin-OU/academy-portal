import { can, type Role } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Tx } from "../../db/client.js";
import { forbidden } from "../../errors.js";
/** Every seat/resource writer uses this lock before reading availability. No network calls inside it. */
export async function lockLive(tx: Tx, tenantId: string) {
  // Attendance/erasure lock the tenant before touching people. Take a compatible
  // FK lock first so they cannot hold that row while waiting for our advisory lock.
  await tx`select id from tenants where id=${tenantId} for key share`;
  await tx`select pg_advisory_xact_lock(hashtext(${"live-logistics:" + tenantId}))`;
}
export async function liveActor(tx: Tx, user: Claims, permission?: "teach" | "manageOrg"): Promise<Claims> {
  const [person] = await tx<
    { roles: Role[]; external: boolean }[]
  >`select roles,external from users where id=${user.sub} and tenant_id=${user.tid} and erased_at is null and suspended_at is null`;
  if (
    !person ||
    (permission &&
      (person.external || !(can(person, permission) || (permission === "teach" && can(person, "manageOrg")))))
  )
    throw forbidden();
  return { ...user, roles: person.roles };
}
