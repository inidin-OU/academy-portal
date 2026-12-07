/**
 * When a person's sessions end (the sign-in plugin's `revokedBefore`): the marks in Redis for the
 * person, the account and the one session, and from the database what a restart can't lose (HR
 * identity changes, a changed email, new administrative roles, suspension or deletion) and the
 * latest maintenance lock (ADR 0284).
 */
import { dutyRoles } from "@academy/contracts";
import type { Services } from "../services.js";
import { revokedAccountKey, revokedKey, revokedSessionKey, REVOKE_FOREVER, type Claims } from "./plugin.js";

/** What the database says about the person's sessions: HR cutoffs, a changed email, new duty roles, a block. */
function pendingOf(sql: Services["sql"], claims: Claims) {
  return sql<{ cutoff: string | null; staleEmail: boolean; rolesChanged: string | null; blocked: boolean }[]>`
        select (select max(revoke_before) from hr_identity_pending where user_id=${claims.sub} or account_id=${claims.acc ?? null}) as cutoff,
          exists(select 1 from accounts where id=${claims.acc ?? null} and email <> ${claims.email}) as stale_email,
          (select floor(extract(epoch from roles_changed_at))::bigint from users where id=${claims.kind === "account" ? null : claims.sub}
            and not (array(select unnest(roles) intersect select unnest(${[...dutyRoles]}::text[])) <@ ${claims.roles ?? []}::text[])) as roles_changed,
          -- Suspended, erased or being deleted ends a session from the database too, not only through
          -- the mark in Redis, which a restart without its file loses.
          (exists(select 1 from users where id=${claims.kind === "account" ? null : claims.sub} and (suspended_at is not null or erased_at is not null))
            or exists(select 1 from accounts where id=${claims.acc ?? null} and deletion_requested_at is not null)) as blocked`;
}

/** The moment before which the claims' tokens no longer count, REVOKE_FOREVER, or null. */
export const revokedBeforeOf =
  (services: Pick<Services, "sql" | "redis" | "maintenance">) =>
  async (claims: Claims): Promise<number | null> => {
    const [byUser, byAccount, bySession] = await services.redis.mget(
      revokedKey(claims.sub),
      claims.acc ? revokedAccountKey(claims.acc) : revokedKey(claims.sub),
      claims.sid ? revokedSessionKey(claims.sid) : revokedKey(claims.sub),
    );
    // This one session was signed out: its token ends now, the person's other sessions stay.
    if (claims.sid && bySession !== null) return REVOKE_FOREVER;
    const values = [byUser, byAccount].filter((v): v is string => v !== null).map(Number);
    const [pending] = await pendingOf(services.sql, claims);
    if (pending?.blocked) return REVOKE_FOREVER;
    // Also fences a sign-in already in flight when the address changed, after the queue drained.
    if (pending?.staleEmail) return REVOKE_FOREVER;
    if (pending?.cutoff) values.push(Number(pending.cutoff));
    // A session signed before the person gained an administrative role lacks it: it ends, and the next sign-in brings it
    // (migrations/0214_roles_changed_at.sql). Roles taken away need no new session: rolesInForce drops them.
    if (pending?.rolesChanged) values.push(Number(pending.rolesChanged));
    // Every session from before the latest maintenance lock is over (ADR 0284): people sign in anew afterwards.
    const lock = (await services.maintenance.state()).lastLockStart;
    if (lock) values.push(lock);
    return values.length ? Math.max(...values) : null;
  };
