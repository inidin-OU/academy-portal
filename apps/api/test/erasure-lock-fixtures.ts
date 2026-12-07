/** Holds and observes database locks while erasure and billing operations complete. */
import type { Tx } from "../src/db/client.js";
import { type TestContext } from "./helpers.js";

/** Create lock holders, blocked-statement observers and row probes for the active test database. */
export function erasureLockFixtures(sql: () => TestContext["services"]["sql"]) {
  /**
   * A transaction that locks the organisation's row in `mode` (a Checkout's FOR NO KEY UPDATE, or FOR UPDATE) and
   * keeps it until `release`; `then` runs in it before it commits.
   */
  function holdOrganisation(
    tenantId: string,
    mode: "for update" | "for no key update",
    then: (tx: Tx) => Promise<unknown> = async () => undefined,
  ) {
    let release!: () => void, held!: (pid: number) => void;
    const released = new Promise<void>((r) => (release = r));
    const pid = new Promise<number>((r) => (held = r));
    const done = sql().begin(async (tx) => {
      await tx.unsafe(`select id from tenants where id = $1 ${mode}`, [tenantId]);
      held((await tx<{ pid: number }[]>`select pg_backend_pid() as pid`)[0]!.pid);
      await released;
      await then(tx);
    });
    // A holder that fails before it holds the lock must not leave the test waiting for its pid.
    void done.catch(() => held(0));
    return { pid, release, done };
  }

  /** A call's outcome without throwing, and whether it has one yet. */
  function settle<T>(p: Promise<T>) {
    const s = { settled: false, outcome: undefined as unknown as Promise<{ value: T | null; err: unknown }> };
    s.outcome = p
      .then(
        (value) => ({ value, err: null as unknown }),
        (err: unknown) => ({ value: null, err }),
      )
      .finally(() => {
        s.settled = true;
      });
    return s;
  }

  /**
   * The statement waiting for the holder's lock, once one waits; null if none does within about `seconds` (an
   * erasure first deletes at the providers and in the store, which takes a while on a busy runner).
   */
  async function waitingFor(holder: number, run: { settled: boolean }, seconds = 5): Promise<string | null> {
    for (let i = 0; i < seconds * 50 && !run.settled; i++) {
      // pg_stat_activity may have sampled the preceding statement before pg_blocking_pids observes the new wait.
      const [waiting] = await sql()<{ pid: number }[]>`select pid from pg_stat_activity
        where datname = current_database() and ${holder}::int = any(pg_blocking_pids(pid))`;
      if (waiting) {
        // A fresh statement sees the blocked backend's current query. Keep checking the same blocker and PID.
        const [activity] = await sql()<{ query: string }[]>`select query from pg_stat_activity
          where pid = ${waiting.pid} and state = 'active' and wait_event_type = 'Lock'
            and ${holder}::int = any(pg_blocking_pids(pid))`;
        if (activity) return activity.query;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    return null;
  }

  /** Whether nobody holds a lock on the row: another connection locks it at once (NOWAIT) and lets go. */
  async function free(
    table: "organisation_subscriptions" | "organisation_subscription_addons" | "organisation_addon_orders" | "accounts",
    id: string,
  ) {
    try {
      await sql().begin((tx) => tx.unsafe(`select id from ${table} where id = $1 for update nowait`, [id]));
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === "55P03") return false;
      throw err;
    }
  }
  return { holdOrganisation, settle, waitingFor, free };
}
