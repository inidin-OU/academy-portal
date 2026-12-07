/** A failed payout waits for organisation erasure before locking the payout it will book back (ADR 0315). */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { markPayout, payoutFailedAtProvider } from "../src/payments/marketplace-runs.js";
import { createTestApp, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

it.each(["manual", "provider"] as const)(
  "a %s failure waits at the tenant and leaves the payout free",
  async (source) => {
    const { sql } = ctx.services;
    const [tenant] = await sql<{ id: string }[]>`insert into tenants (slug, name)
    values (${"payout-lock-" + randomUUID()}, 'Payout lock') returning id`;
    const [run] = await sql<{ id: string }[]>`insert into marketplace_payout_runs (status, cutoff)
    values ('released', now()) returning id`;
    onTestFinished(async () => {
      await sql.begin(async (tx) => {
        await tx`delete from marketplace_entries where tenant_id = ${tenant!.id}`;
        await tx`delete from marketplace_payout_runs where id = ${run!.id}`;
        await tx`delete from tenants where id = ${tenant!.id}`;
      });
    });
    const [payout] = await sql<{ id: string }[]>`insert into marketplace_payouts
    (tenant_id, run_id, amount_cents, currency, status) values (${tenant!.id}, ${run!.id}, 500, 'eur', 'released')
    returning id`;
    const id = payout!.id;
    let operation: Promise<unknown> | undefined;
    try {
      await sql.begin(async (holder) => {
        await holder`select id from tenants where id = ${tenant!.id} for update`;
        const [session] = await holder<{ pid: number }[]>`select pg_backend_pid() as pid`;
        operation =
          source === "manual"
            ? markPayout(sql, id, false, "refused", null)
            : payoutFailedAtProvider(sql, id, "refused");
        // Attach the rejection handler while the database work is in flight.
        void operation.catch(() => {});
        await expect
          .poll(
            async () => {
              const [waiter] = await sql`select 1 from pg_stat_activity where datname = current_database()
          and ${session!.pid}::int = any(pg_blocking_pids(pid))`;
              return !!waiter;
            },
            { timeout: 10000 },
          )
          .toBe(true);
        await holder`select id from marketplace_payouts where id = ${id} for update nowait`;
      });
    } finally {
      await operation;
    }
    const [result] = await sql`select status from marketplace_payouts where id = ${id}`;
    expect(result?.status).toBe("failed");
  },
);
