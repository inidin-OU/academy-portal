/** Builds session policy and records sign-in activity in the appropriate audit log. */
import { withThrough } from "../compliance/through.js";

import type postgres from "postgres";

import { withTenant, type Sql } from "../db/client.js";
import { audit, entryHash, GENESIS } from "../compliance/audit.js";
import type { Claims } from "./plugin.js";
import { twoFactorDeadline } from "./two-factor.js";
export { defaultSettings, loadSettings } from "./platform-settings.js";

/**
 * Appends to the platform's own log, hash-chained like an organisation's audit log. Keep `details`
 * free of personal data: ids and counts, not names or emails.
 */
export async function platformAudit(
  sql: Sql,
  input: { actorId: string | null; action: string; target?: string; details?: Record<string, unknown> },
): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('audit:platform'))`;
    const [last] = await tx<
      { seq: string; hash: string }[]
    >`select seq, hash from platform_audit_log order by seq desc limit 1`;
    const entry = {
      seq: last ? Number(last.seq) + 1 : 1,
      actorId: input.actorId,
      action: input.action,
      target: input.target ?? null,
      details: withThrough(input.details),
      createdAt: new Date().toISOString(),
      prevHash: last?.hash ?? GENESIS,
    };
    const hash = entryHash("platform", entry);
    await tx`
      insert into platform_audit_log (seq, actor_id, action, target, details, created_at, prev_hash, hash)
      values (${entry.seq}, ${entry.actorId}, ${entry.action}, ${entry.target}, ${tx.json(entry.details as postgres.JSONValue)},
              ${entry.createdAt}, ${entry.prevHash}, ${hash})
    `;
  });
}

/** What sessions report about the platform's rules (see `SessionPolicy`). */
export const platformPolicy = (sql: Sql, allowSignup: boolean) => ({
  twoFactorDeadline: (accountId: string, adminSince: Date | null, globalAdminSince?: Date | null) =>
    twoFactorDeadline(sql, allowSignup, accountId, adminSince, globalAdminSince ?? null),
});

/**
 * Records something a person did to their own sign-in: in the audit log of the organisation the
 * session is in, or in the platform's log for a session without one.
 */
export async function recordForSession(
  sql: Sql,
  user: Claims,
  action: string,
  details?: Record<string, unknown>,
): Promise<void> {
  if (user.tid) {
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, { tenantId: user.tid, actorId: user.sub, action, target: `user:${user.sub}`, details }),
    );
  } else {
    await platformAudit(sql, { actorId: user.acc ?? null, action, target: `account:${user.acc}`, details });
  }
}
