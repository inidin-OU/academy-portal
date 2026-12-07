import type { HubRole } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { can, type Claims } from "../../auth/plugin.js";

/**
 * The caller's role in a hub: their membership, or owner rights for tenant
 * admins (moderation). Null when they cannot see the hub at all. Hubs are for the organisation's
 * own people: learners from its catalog (ADR 0023) have none.
 */
export async function hubRole(tx: Tx, user: Claims, hubId: string): Promise<HubRole | null> {
  const [row] = await tx<{ exists: boolean; role: HubRole | null }[]>`
    select true as exists, (select m.role from hub_members m join users u on u.id = m.user_id
        where m.hub_id = h.id and m.user_id = ${user.sub} and not u.external) as role
    from hubs h where h.id = ${hubId}
  `;
  if (!row) return null;
  if (row.role) return row.role;
  return can(user, "manageOrg") ? "owner" : null;
}

/** A learner from the organisation's public catalog (ADR 0023), who learns there and nothing else. */
export async function catalogLearner(tx: Tx, userId: string): Promise<boolean> {
  const [u] = await tx<{ external: boolean }[]>`select external from users where id = ${userId}`;
  return u?.external ?? false;
}

export const canEdit = (role: HubRole | null) => role === "owner" || role === "editor";
