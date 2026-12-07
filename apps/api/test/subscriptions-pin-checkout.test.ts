import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for startOrgCheckout (billing/subscriptions.ts): the Stripe calls in order with their keys and
 * forms, the rows a Checkout opens, what Stripe failing or a missing URL leaves behind, and which refusal wins.
 * A Checkout lost to another administrator is in subscriptions-pin-race.test.ts; recorder and helpers in
 * subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { startOrgCheckout } from "../src/billing/subscriptions.js";
import { HttpError } from "../src/errors.js";
import { keyHintOf } from "../src/payments/platform-stripe.js";
import { StripeError } from "../src/payments/stripe.js";
import { signup, type TestContext } from "./helpers.js";
import { SECRET, sessionOf, planFixtures, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, line, pinKit, recordingStripe } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  200_000,
);
const { coupons, call, setPlans, voucher } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);
const { who, addonRows, orders, redemptions } = kit;
type Choice = Parameters<typeof startOrgCheckout>[2];

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_checkout",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.server.address() as AddressInfo).port}`,
      automaticTax: true,
      invoices: false,
    },
  });
  original = await ctx.services.sql<
    PlanRow[]
  >`select key, published, learners, quotas from pricing_plans order by position`;
  await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
  await ctx.services.sql`update organisation_addons set published = true where key in ('lab_node', 'factory_runs_25')`;
}, 120000);
afterEach(() => stripe.answerWith(null));
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing and add-ons come back.
  await ctx.services.sql`update organisation_addons set published = false`;
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

/** One Checkout line in Stripe's form: the plan, packs (both with an interval) or an add-on paid once. */
const lineForm = (i: number, quantity: number, unit: number, product: string, interval?: string) => ({
  [`line_items[${i}][quantity]`]: String(quantity),
  [`line_items[${i}][price_data][currency]`]: "eur",
  [`line_items[${i}][price_data][unit_amount]`]: String(unit),
  ...(interval ? { [`line_items[${i}][price_data][recurring][interval]`]: interval } : {}),
  [`line_items[${i}][price_data][product]`]: product,
  [`line_items[${i}][price_data][tax_behavior]`]: "exclusive",
});
const catalogue = async () => {
  const rows = await ctx.services.sql<{ key: string; onceCents: number | null; yearlyCents: number | null }[]>`
    select key, once_cents, yearly_cents from organisation_addons where key in ('lab_node', 'factory_runs_25')`;
  return {
    runs: rows.find((r) => r.key === "factory_runs_25")!.onceCents!,
    nodeYear: rows.find((r) => r.key === "lab_node")!.yearlyCents!,
  };
};

/**
 * A waiting Checkout replaced through the route by a yearly one with a pack, two add-ons (one paid once, a lab
 * node) and a voucher: the Stripe calls it made and the rows it left.
 */
async function replaced() {
  const first = await kit.started({ plan: "business", interval: "month" });
  const org = first.org,
    tenantId = org.user.tenantId;
  const v = await voucher({ percentOff: 20, appliesTo: "organisation_plan", tenantId });
  // Existing vouchers can still carry the unrestricted coupon made before product scoping.
  await ctx.services.sql`update platform_vouchers set stripe_coupon_id = 'old_unrestricted',
    stripe_key_hint = ${keyHintOf("sk_test_org_pin_checkout")} where code = ${v.code}`;
  const { runs, nodeYear } = await catalogue();
  const from = stripe.mark(),
    before = Date.now();
  const r = await call(org, "POST", "/v1/admin/plan/checkout", {
    plan: "business",
    interval: "year",
    extraPacks: 1,
    voucher: v.code,
    addons: [
      { addon: "factory_runs_25", quantity: 2 },
      { addon: "lab_node", quantity: 1 },
    ],
  });
  const after = Date.now();
  expect(r.statusCode, r.body).toBe(200);
  const url = r.json().url as string,
    cs = sessionOf(url);
  const [made] = await ctx.services.sql<
    { id: string }[]
  >`select id from organisation_subscriptions where checkout_id = ${cs}`;
  return { first, org, tenantId, id: made!.id, cs, url, calls: stripe.since(from), before, after, runs, nodeYear };
}

it("replaces a waiting Checkout: coupon, old Checkout expired, new one opened, with this form", async () => {
  const { first, org, tenantId, id, calls, before, after, runs } = await replaced();
  expect(calls.map(line)).toEqual([
    "POST coupons",
    `POST checkout/sessions/${first.sessionId}/expire`,
    "POST checkout/sessions",
  ]);
  expect(calls.slice(1).map((c) => c.key)).toEqual([`expire-org-${first.id}`, `org-plan-${id}`]);
  expect(calls[1]!.form).toEqual({});
  const eligible = Object.entries(calls[0]!.form)
    .filter(([key]) => key.startsWith("applies_to[products]"))
    .map(([, product]) => product);
  expect(eligible.sort()).toEqual([
    "academy_org_learner_pack",
    "academy_org_plan_business",
    "academy_org_plan_enterprise",
    "academy_org_plan_team",
  ]);
  const lines = calls[2]!.form;
  const totals = [0, 1, 2].map((i) => ({
    product: lines[`line_items[${i}][price_data][product]`]!,
    amount: Number(lines[`line_items[${i}][price_data][unit_amount]`]) * Number(lines[`line_items[${i}][quantity]`]),
  }));
  const percent = Number(calls[0]!.form.percent_off) / 100;
  const discounted = totals
    .filter((item) => eligible.includes(item.product))
    .reduce((sum, item) => sum + item.amount, 0);
  expect(await redemptions(id)).toEqual([{ discountCents: discounted * percent, way: "checkout" }]);
  expect((totals.reduce((sum, item) => sum + item.amount, 0) - discounted) * percent).toBe(200);
  const [u] = await ctx.services.sql<{ locale: string | null }[]>`select locale from users where id = ${org.user.id}`;
  const { expires_at: expires, ...form } = calls[2]!.form;
  // An hour from the moment the request was made.
  expect(Number(expires)).toBeGreaterThanOrEqual(Math.floor(before / 1000) + 3600);
  expect(Number(expires)).toBeLessThanOrEqual(Math.floor(after / 1000) + 3600);
  expect(form).toEqual({
    mode: "subscription",
    ...lineForm(0, 1, 20000, "academy_org_plan_business", "year"),
    ...lineForm(1, 1, 1200, "academy_org_learner_pack", "year"),
    ...lineForm(2, 2, runs, "academy_addon_factory_runs_25"),
    customer_email: org.user.email,
    client_reference_id: id,
    success_url: "https://academy.example.test/admin/plan?checkout=done",
    cancel_url: "https://academy.example.test/admin/plan",
    "metadata[academy_org_plan]": id,
    "metadata[tenant_id]": tenantId,
    "subscription_data[metadata][academy_org_plan]": id,
    "subscription_data[metadata][tenant_id]": tenantId,
    payment_method_collection: "always",
    billing_address_collection: "required",
    "tax_id_collection[enabled]": "true",
    "excluded_payment_method_types[0]": "klarna",
    locale: u!.locale ?? "auto",
    "automatic_tax[enabled]": "true",
    "discounts[0][coupon]": coupons.at(-1)!.id,
  });
});

it("replaces a waiting Checkout: the old row expired, the new one waits with its request and bookings", async () => {
  const { first, tenantId, id, cs, url, calls, runs, nodeYear } = await replaced();
  const expires = Number(calls[2]!.form.expires_at);
  const metadata = { academy_org_plan: id, tenant_id: tenantId };
  expect(await kit.row(first.id)).toMatchObject({ status: "expired", checkoutUrl: null });
  const row = await kit.row(id);
  expect(row).toMatchObject({
    status: "pending",
    plan: "business",
    interval: "year",
    amountCents: 20000,
    extraPacks: 1,
    extraCents: 1200,
    currency: "eur",
    stripeAccount: "acct_platform",
    stripeLive: false,
    checkoutId: cs,
    checkoutUrl: url,
    subscriptionId: null,
  });
  expect(row.checkoutRequest).toMatchObject({
    mode: "subscription",
    client_reference_id: id,
    metadata,
    subscription_data: { metadata },
    automatic_tax: { enabled: true },
    discounts: [{ coupon: coupons.at(-1)!.id }],
    expires_at: expires,
  });
  expect((row.checkoutRequest as { line_items: unknown }).line_items).toEqual([
    {
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: 20000,
        recurring: { interval: "year" },
        product: "academy_org_plan_business",
        tax_behavior: "exclusive",
      },
    },
    {
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: 1200,
        recurring: { interval: "year" },
        product: "academy_org_learner_pack",
        tax_behavior: "exclusive",
      },
    },
    {
      quantity: 2,
      price_data: {
        currency: "eur",
        unit_amount: runs,
        product: "academy_addon_factory_runs_25",
        tax_behavior: "exclusive",
      },
    },
  ]);
  expect(await orders(tenantId)).toEqual([
    {
      addon: "factory_runs_25",
      quantity: 2,
      amountCents: runs * 2,
      currency: "eur",
      status: "pending",
      checkoutId: cs,
      stripeAccount: "acct_platform",
      stripeLive: false,
    },
  ]);
  expect(await addonRows(id)).toMatchObject([
    { addon: "lab_node", status: "requested", unitCents: nodeYear, interval: "year", endedAt: null },
  ]);
  // The voucher is checked against the plan and its packs: 20 % of 20000 + 130800.
  expect(await redemptions(id)).toEqual([{ discountCents: 4240, way: "checkout" }]);
});

it("keeps Stripe's cent amount on the voucher redemption when Checkout rounds a half cent", async () => {
  const { sql } = ctx.services;
  const [before] = await sql<
    { monthlyCents: number }[]
  >`select monthly_cents from pricing_plans where key = 'business'`;
  const org = await signup(ctx.app);
  const v = await voucher({ percentOff: 50, appliesTo: "organisation_plan", tenantId: org.user.tenantId });
  try {
    await sql`update pricing_plans set monthly_cents = 101 where key = 'business'`;
    stripe.answerWith((c) =>
      c.path === "checkout/sessions" && c.method === "POST"
        ? [
            200,
            {
              id: "cs_pin_cent",
              url: "https://checkout.stripe.test/cs_pin_cent",
              total_details: { amount_discount: 51 },
            },
          ]
        : undefined,
    );
    await startOrgCheckout(kit.deps(), who(org), { plan: "business", interval: "month", extraPacks: 0 }, v.code);
    const [row] = await sql<
      { id: string }[]
    >`select id from organisation_subscriptions where tenant_id = ${org.user.tenantId}`;
    expect(await redemptions(row!.id)).toEqual([{ discountCents: 51, way: "checkout" }]);
  } finally {
    await sql`update pricing_plans set monthly_cents = ${before!.monthlyCents} where key = 'business'`;
  }
});

it("Stripe refusing the Checkout: 502, the row, add-ons and voucher redemption end; the voucher is free", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const v = await voucher({ percentOff: 10, appliesTo: "organisation_plan", tenantId });
  const body = {
    plan: "business",
    interval: "month",
    voucher: v.code,
    addons: [
      { addon: "factory_runs_25", quantity: 1 },
      { addon: "lab_node", quantity: 1 },
    ],
  };
  stripe.answerWith((c) =>
    c.path === "checkout/sessions" ? [500, { error: { type: "api_error", message: "Stripe is down" } }] : undefined,
  );
  const from = stripe.mark();
  const r = await call(org, "POST", "/v1/admin/plan/checkout", body);
  stripe.answerWith(null);
  expect(r.statusCode).toBe(502);
  expect(r.json()).toEqual({
    error: "plan_stripe_failed",
    message: "Stripe didn't answer as expected; try again in a moment",
  });
  const calls = stripe.since(from);
  expect(calls.map(line)).toEqual(["POST coupons", "POST checkout/sessions"]);
  const id = calls[1]!.form.client_reference_id!;
  expect(calls[1]!.key).toBe(`org-plan-${id}`);
  expect(await kit.row(id)).toMatchObject({ status: "expired", checkoutId: null, checkoutUrl: null });
  expect((await orders(tenantId)).map((o) => [o.addon, o.status, o.checkoutId])).toEqual([
    ["factory_runs_25", "expired", null],
  ]);
  const nodes = await addonRows(id);
  expect(nodes).toMatchObject([{ addon: "lab_node", status: "ended" }]);
  expect(nodes[0]!.endedAt).not.toBeNull();
  expect(await redemptions(id)).toEqual([]);
  // The voucher, one redemption for this organisation, takes the next Checkout.
  const again = await call(org, "POST", "/v1/admin/plan/checkout", body);
  expect(again.statusCode, again.body).toBe(200);
});

it("a Checkout without a usable https address: 502, the rows end, the session expired at Stripe", async () => {
  const org = await signup(ctx.app);
  const choice: Choice = {
    plan: "business",
    interval: "month",
    extraPacks: 0,
    addons: [{ addon: "lab_node", quantity: 1 }],
  };
  const logged: [unknown, string][] = [];
  const deps = { ...kit.deps(), log: { error: (obj: unknown, msg: string) => void logged.push([obj, msg]) } };
  for (const answer of [
    { id: "cs_pin_plain", url: "http://checkout.stripe.test/cs_pin_plain" },
    { id: "cs_pin_none" },
    { id: "cs_pin_user", url: "https://user:secret@checkout.stripe.test/cs_pin_user" },
  ]) {
    // Stripe expires the first; it doesn't know the others (404): that failure is logged, the answer stays.
    stripe.answerWith((c) => {
      if (c.path === "checkout/sessions") return [200, answer];
      return c.path === "checkout/sessions/cs_pin_plain/expire" ? [200, { ...answer, status: "expired" }] : undefined;
    });
    const from = stripe.mark(),
      seen = logged.length;
    const err = await failure(startOrgCheckout(deps, who(org), choice));
    expect(err, answer.id).toBeInstanceOf(StripeError);
    expect(err).toMatchObject({ status: 502, message: "missing Checkout URL" });
    const id = stripe.since(from)[0]!.form.client_reference_id!;
    expect(stripe.since(from).map((c) => [line(c), c.key])).toEqual([
      ["POST checkout/sessions", `org-plan-${id}`],
      [`POST checkout/sessions/${answer.id}/expire`, `expire-org-${id}`],
    ]);
    expect(await kit.row(id)).toMatchObject({ status: "expired", checkoutId: null, checkoutUrl: null });
    expect(await addonRows(id)).toMatchObject([{ status: "ended" }]);
    const failed = [{ orgSubscription: id, err: { status: 404 } }, "organisation plan Checkout not expired"];
    expect(logged.slice(seen)).toMatchObject(answer.id === "cs_pin_plain" ? [] : [failed]);
  }
});

it("refuses in this order, before any Stripe call: no Stripe, plan, add-ons, a plan running", async () => {
  const run = await kit.running({ plan: "business", interval: "month" });
  const [max] = await ctx.services.sql<
    { maxQuantity: number }[]
  >`select max_quantity from organisation_addons where key = 'factory_runs_25'`;
  const noStripe = { sql: ctx.services.sql, config: { ...ctx.config, stripe: null } };
  const free: Choice = {
    plan: "free",
    interval: "month",
    extraPacks: 0,
    addons: [{ addon: "consulting_hour", quantity: 1 }],
  };
  const cases: [() => Promise<string>, number, string, string][] = [
    [
      () => startOrgCheckout(noStripe, who(run.org), free),
      409,
      "plan_unavailable",
      "plans can't be bought at the moment",
    ],
    [
      () => startOrgCheckout(kit.deps(), who(run.org), free),
      409,
      "plan_unavailable",
      "this plan can't be bought for this interval",
    ],
    [
      () => startOrgCheckout(kit.deps(), who(run.org), { ...free, plan: "business" }),
      409,
      "addon_unavailable",
      "consulting_hour can't be booked with this plan",
    ],
    [
      () =>
        startOrgCheckout(kit.deps(), who(run.org), {
          plan: "business",
          interval: "month",
          extraPacks: 0,
          addons: [{ addon: "factory_runs_25", quantity: max!.maxQuantity + 1 }],
        }),
      400,
      "addon_quantity",
      `at most ${max!.maxQuantity} of factory_runs_25`,
    ],
    [
      () => startOrgCheckout(kit.deps(), who(run.org), { plan: "business", interval: "month", extraPacks: 0 }),
      409,
      "plan_subscribed",
      "the organisation has a plan; change it instead",
    ],
  ];
  const from = stripe.calls.length;
  // One after the other: each refusal is read before the next call starts.
  for (const [attempt, statusCode, code, message] of cases) {
    const err = await failure(attempt());
    expect(err, code).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ statusCode, code, message });
  }
  expect(stripe.calls.slice(from)).toEqual([]);
  expect((await kit.row(run.id)).status).toBe("active");
});
