import type { Sql, Tx } from "../db/client.js";

/**
 * The per-person lock of the move into the platform's memory (ADR 0352, companion/merge.ts): taken
 * by the move for the account it works on, and by every companion worker that writes for a
 * membership still queued for it, so nothing is written at the organisation while the move runs.
 */
export const mergeLock = (tx: Tx | Sql, accountId: string) =>
  tx`select pg_advisory_xact_lock(hashtext('companion-merge:' || ${accountId}::text))`;

/**
 * Runs a companion worker's work for one membership outside a running move (ADR 0352). Only a
 * membership queued in `companion_merge_pending` waits: the queue is filled by migration 0399
 * before the application starts, so a membership not queued now is never queued while it runs.
 * Done while the lock is held, the work either comes before the move (which then takes what it
 * wrote along) or after it (and finds nothing of the membership's any more, so it writes nothing).
 */
export async function outsideMerge<T>(sql: Sql, userId: string, fn: () => Promise<T>): Promise<T> {
  const [queued] = await sql<
    { accountId: string }[]
  >`select account_id from companion_merge_pending where user_id = ${userId}`;
  if (!queued) return fn();
  return sql.begin(async (tx) => {
    await mergeLock(tx, queued.accountId);
    return fn();
  }) as Promise<T>;
}
