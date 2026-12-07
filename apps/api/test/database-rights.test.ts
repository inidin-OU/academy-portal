import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../src/db/client.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** Rights in the portal's database that were once too wide or too narrow. */
let ctx: TestContext;
const sql = () => ctx.services.sql;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

describe("the database's rights", () => {
  it("lets the monitor see how old the oldest open transaction of another session is", async () => {
    await sql()`do $$ begin if not exists (select from pg_roles where rolname = 'test_monitor_1118') then create role test_monitor_1118 nologin; end if; end $$`;
    await sql()`grant usage on schema public to test_monitor_1118`;
    await sql()`grant select on ops_database to test_monitor_1118`;
    await sql()`grant execute on function ops_oldest_transaction_seconds() to test_monitor_1118`;
    const other = await sql().reserve();
    try {
      await other`begin`;
      await other`select txid_current()`;
      await new Promise((r) => setTimeout(r, 1200));
      const seen = await sql().begin(async (tx) => {
        await tx`set local role test_monitor_1118`;
        return (await tx<{ s: number }[]>`select oldest_transaction_seconds as s from ops_database`)[0]!.s;
      });
      expect(seen).toBeGreaterThanOrEqual(1);
    } finally {
      await other`rollback`;
      other.release();
    }
  });

  it("gives the portal's own role no beta codes and only its organisation's plans and subscriptions", async () => {
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    await sql()`insert into organisation_plans (tenant_id, plan, note) values (${b.user.tenantId}, 'business', 'test') on conflict (tenant_id) do nothing`;
    const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(sql(), { tenantId: a.user.tenantId }, fn);
    await expect(asA((tx) => tx`select code from beta_codes limit 1`)).rejects.toMatchObject({ code: "42501" });
    await expect(
      asA(
        (tx) =>
          tx`insert into organisation_plans (tenant_id, plan, note) values (${b.user.tenantId}, 'enterprise', 'x')`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      await asA((tx) => tx`select tenant_id from organisation_plans where tenant_id = ${b.user.tenantId}`),
    ).toHaveLength(0);
    expect(
      await asA((tx) => tx`select id from organisation_subscriptions where tenant_id <> ${a.user.tenantId}`),
    ).toHaveLength(0);
    expect(
      await asA((tx) => tx`select id from organisation_subscription_addons where tenant_id <> ${a.user.tenantId}`),
    ).toHaveLength(0);
    // Its own organisation's plan it still reads (the effective plan, quotas).
    await sql()`insert into organisation_plans (tenant_id, plan, note) values (${a.user.tenantId}, 'business', 'test') on conflict (tenant_id) do nothing`;
    expect(await asA((tx) => tx`select plan from organisation_plans`)).toEqual([{ plan: "business" }]);
  });
});
