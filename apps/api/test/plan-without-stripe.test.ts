import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * A running plan while the platform's Stripe account isn't connected: every
 * way of changing the plan, the voucher too, says that Stripe is missing, not that there is no plan.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

describe("a running plan without Stripe", () => {
  it("answers plan_unavailable for the voucher as for the plan's other ways", async () => {
    ctx.config.stripe = null;
    const org = await signup(ctx.app);
    // A subscription as Stripe left it (a double: no Stripe here to ask).
    await ctx.services.sql`
      insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, subscription_id, status, period_end, started_at)
      values (${org.user.tenantId}, 'business', 'month', 69900, 'eur', ${`sub_nostripe_${org.slug}`}, 'active', now() + interval '20 days', now() - interval '10 days')`;
    const post = (url: string, payload: object = {}) =>
      ctx.app.inject({ method: "POST", url, headers: bearer(org.token), payload });
    const voucher = await post("/v1/admin/plan/voucher", { code: "TEST-3C-GUT" });
    expect(voucher.statusCode, voucher.body).toBe(409);
    expect(voucher.json().error).toBe("plan_unavailable");
    const change = await post("/v1/admin/plan/change", { plan: "business", interval: "year", extraPacks: 0 });
    expect(change.json().error).toBe("plan_unavailable");
  });
});
