import type { Redis } from "ioredis";
import type { Tx } from "../../db/client.js";
import { revokeTokens } from "../../auth/plugin.js";
import { audit, auditBy, type Acting } from "../../compliance/audit.js";
import { reconcile } from "../teams/records.js";

/**
 * Suspends or reactivates a membership, from SCIM or the integration API; open trainings drop.
 * Returns what changed, null when it already was so. Call `applySessions` after the commit.
 */
export async function setMembershipActive(
  tx: Tx,
  by: Acting,
  userId: string,
  active: boolean,
): Promise<"suspended" | "reactivated" | null> {
  const [u] = await tx<{ suspendedAt: Date | null }[]>`select suspended_at from users where id = ${userId} for update`;
  if (!u || active === !u.suspendedAt) return null;
  await tx`update users set suspended_at = ${active ? null : new Date()} where id = ${userId}`;
  await audit(tx, auditBy(by, active ? "user.reactivated" : "user.suspended", `user:${userId}`));
  await reconcile(tx, by.tenantId, { userId });
  return active ? "reactivated" : "suspended";
}

/**
 * Suspended: sessions end. Active again: the person signs in as before, with a new session. The
 * sessions from before the suspension stay over: taking the mark away
 * brought them back for the rest of their eight hours.
 */
export async function applySessions(
  redis: Redis,
  userId: string,
  changed: "suspended" | "reactivated" | null,
): Promise<void> {
  if (changed === "suspended") await revokeTokens(redis, userId);
  // From the reactivation on, new sessions work; the ones from before stay over.
  if (changed === "reactivated") await revokeTokens(redis, userId, Math.floor(Date.now() / 1000));
}
