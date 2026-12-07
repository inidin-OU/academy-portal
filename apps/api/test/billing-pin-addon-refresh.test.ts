import { createPublicPlanTestApp } from "./public-fixtures.js";
// Pins reading an add-on order's Checkout back (billing/addon-orders.ts refreshAddonOrder) as it is before it is cut
// into steps: the Checkout must be the order's, what was paid must be what was sold, and only then the order moves on.
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { refreshAddonOrder } from "../src/billing/addon-orders.js";
import { signup, type TestContext } from "./helpers.js";

type Obj = Record<string, any>;
let ctx: TestContext, stripe: Server, tenant: string;
/** The Checkout Sessions the double answers with, by id; a session's line items under `lines`. */
const sessions = new Map<string, Obj>();

/** A Stripe double that only reads Checkout Sessions back. */
function fakeStripe(): Server {
  return createServer((req, res) => {
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const m = /^\/v1\/checkout\/sessions\/([^/?]+)(\/line_items)?/.exec(req.url!);
    const s = m ? sessions.get(decodeURIComponent(m[1]!)) : undefined;
    if (!s) return json(404, { error: { message: "not in the double" } });
    return json(200, m![2] ? { object: "list", data: s.lines ?? [] } : s);
  });
}

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    stripe: {
      secretKey: "sk_test_pin_addons",
      webhookSecret: "whsec_pin_addons",
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  });
  tenant = (await signup(ctx.app)).user.tenantId;
}, 120000);
afterAll(async () => {
  await ctx?.close();
  stripe?.close();
});

const sql = () => ctx.services.sql;
const deps = () => ({ sql: sql(), config: ctx.config, mailer: ctx.services.mailer, log: { warn() {}, error() {} } });
/** A pending order with a Checkout of its own, as startAddonCheckout leaves it. */
async function order(addon: string, quantity: number, amountCents: number) {
  const checkoutId = `cs_pin_${randomBytes(5).toString("hex")}`;
  const [o] = await sql()<{ id: string }[]>`insert into organisation_addon_orders
    (tenant_id, addon, quantity, amount_cents, currency, status, checkout_id, checkout_url)
    values (${tenant}, ${addon}, ${quantity}, ${amountCents}, 'eur', 'pending', ${checkoutId}, 'https://checkout.stripe.test/x')
    returning id`;
  return { id: o!.id, checkoutId };
}
const stateOf = async (id: string) =>
  (
    await sql()<
      { status: string; checkoutUrl: string | null; paymentIntent: string | null; paidAt: Date | null }[]
    >`select status, checkout_url, payment_intent, paid_at from organisation_addon_orders where id = ${id}`
  )[0]!;

describe("an add-on order read back from Stripe", () => {
  it("refuses a Checkout that isn't the order's, or one paid for another amount, and leaves the order", async () => {
    const other = await order("consulting_hour", 2, 3000);
    sessions.set(other.checkoutId, {
      id: other.checkoutId,
      mode: "payment",
      status: "complete",
      payment_status: "paid",
      amount_subtotal: 3000,
      currency: "eur",
      metadata: { academy_addon_order: randomUUID() },
    });
    await expect(refreshAddonOrder(deps(), other.id)).rejects.toThrow("Checkout binding mismatch");
    expect((await stateOf(other.id)).status).toBe("pending");

    // A line of a plan's Checkout that names no plan of the organisation's.
    const planless = await order("consulting_hour", 2, 3000);
    sessions.set(planless.checkoutId, {
      id: planless.checkoutId,
      mode: "subscription",
      status: "complete",
      payment_status: "paid",
      metadata: { academy_org_plan: randomUUID() },
    });
    await expect(refreshAddonOrder(deps(), planless.id)).rejects.toThrow("Checkout binding mismatch");

    const short = await order("consulting_hour", 2, 3000);
    sessions.set(short.checkoutId, {
      id: short.checkoutId,
      mode: "payment",
      status: "complete",
      payment_status: "paid",
      amount_subtotal: 2999,
      currency: "eur",
      metadata: { academy_addon_order: short.id },
    });
    await expect(refreshAddonOrder(deps(), short.id)).rejects.toThrow("add-on amount mismatch");
    expect((await stateOf(short.id)).status).toBe("pending");
  });

  it("keeps an open Checkout, expires an expired one, and adds a paid pack's runs once", async () => {
    const open = await order("consulting_hour", 1, 15000);
    sessions.set(open.checkoutId, {
      id: open.checkoutId,
      mode: "payment",
      status: "open",
      metadata: { academy_addon_order: open.id },
    });
    await refreshAddonOrder(deps(), open.id);
    expect(await stateOf(open.id)).toMatchObject({ status: "pending", checkoutUrl: "https://checkout.stripe.test/x" });

    const expired = await order("consulting_hour", 1, 15000);
    sessions.set(expired.checkoutId, {
      id: expired.checkoutId,
      mode: "payment",
      status: "expired",
      metadata: { academy_addon_order: expired.id },
    });
    await refreshAddonOrder(deps(), expired.id);
    expect(await stateOf(expired.id)).toMatchObject({ status: "expired", checkoutUrl: null });

    const pack = await order("factory_runs_25", 1, 500);
    sessions.set(pack.checkoutId, {
      id: pack.checkoutId,
      mode: "payment",
      status: "complete",
      payment_status: "paid",
      amount_subtotal: 500,
      currency: "eur",
      payment_intent: { id: "pi_pin_pack" },
      customer: "cus_pin",
      metadata: { academy_addon_order: pack.id },
    });
    await refreshAddonOrder(deps(), pack.id);
    await refreshAddonOrder(deps(), pack.id);
    const paid = await stateOf(pack.id);
    expect(paid).toMatchObject({ status: "fulfilled", checkoutUrl: null, paymentIntent: "pi_pin_pack" });
    expect(paid.paidAt).not.toBeNull();
    const credits = await sql()<
      { runs: number }[]
    >`select runs from organisation_run_credits where order_id = ${pack.id}`;
    expect(credits.map((c) => c.runs)).toEqual([25]);
  });
});
