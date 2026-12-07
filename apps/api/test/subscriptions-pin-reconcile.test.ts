import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for reading a plan back (refreshOrg, reconcileOrg and applyOrgEvent in billing/subscriptions.ts):
 * no Stripe, no Checkout yet, a waiting or expired Checkout, every binding, price and add-on mismatch with its
 * text, and which webhook events find a plan. Recorder and helpers in subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { applyOrgEvent, refreshOrg } from "../src/billing/subscriptions.js";
import { HttpError } from "../src/errors.js";
import { StripeError } from "../src/payments/stripe.js";
import { signup, type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type Obj, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, pinKit, recordingStripe, type Running } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[], live: Running;
const f = planFixtures(
  () => ctx,
  () => original,
  300_000,
);
const { sessions, subs, call, setPlans } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_reconcile",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.server.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  });
  original = await ctx.services.sql<
    PlanRow[]
  >`select key, published, learners, quotas from pricing_plans order by position`;
  await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
  // Business with a pack of learners: a plan item and a pack item at the double.
  live = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  // And an active lab node with its row: the item every add-on mismatch below changes.
  await kit.addonItem(live, 250, "month");
  await refreshOrg(kit.deps(), live.id);
}, 120000);
afterEach(() => stripe.answerWith(null));
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing comes back.
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

/** A lab node booked with a row and not yet set up. */
const requestedNode = async (tenantId: string, subscriptionId: string) => {
  const [r] = await ctx.services.sql<{ id: string }[]>`insert into organisation_subscription_addons
    (tenant_id, subscription_id, addon, status, unit_cents, interval)
    values (${tenantId}, ${subscriptionId}, 'lab_node', 'requested', 250, 'month') returning id`;
  return r!.id;
};
const nodeStatus = async (id: string) =>
  (
    await ctx.services.sql<{ status: string }[]>`select status from organisation_subscription_addons where id = ${id}`
  )[0]!.status;

it("without the platform's Stripe account: 409 plan_unavailable before anything else, the row marked", async () => {
  const org = await signup(ctx.app);
  const [made] = await ctx.services.sql<{ id: string }[]>`insert into organisation_subscriptions
    (tenant_id, plan, interval, amount_cents, currency) values (${org.user.tenantId}, 'pro', 'month', 1000, 'eur')
    returning id`;
  const noStripe = { sql: ctx.services.sql, config: { ...ctx.config, stripe: null } };
  const from = stripe.calls.length;
  const err = await failure(refreshOrg(noStripe, made!.id));
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "plan_unavailable",
    message: "the platform's Stripe account isn't connected",
  });
  expect(await kit.row(made!.id)).toMatchObject({ status: "pending", syncError: true });

  // With Stripe, a row that never got its Checkout ends as expired at once; its booked lab node ends with it.
  const node = await requestedNode(org.user.tenantId, made!.id);
  expect(await refreshOrg(kit.deps(), made!.id)).toEqual({ url: null });
  expect(await kit.row(made!.id)).toMatchObject({ status: "expired", syncError: false, checkoutUrl: null });
  expect(await nodeStatus(node)).toBe("ended");
  expect(stripe.calls.slice(from)).toEqual([]);
  // An unknown row: nothing to read.
  expect(await refreshOrg(kit.deps(), randomUUID())).toBeNull();
  expect(stripe.calls.slice(from)).toEqual([]);
});

it("a waiting Checkout: read once, its address given back; the portal refuses: nothing to manage yet", async () => {
  const waiting = await kit.started({ plan: "pro", interval: "month" });
  let from = stripe.mark();
  expect(await refreshOrg(kit.deps(), waiting.id)).toEqual({ url: waiting.url });
  expect(stripe.trail(from)).toEqual([`GET checkout/sessions/${waiting.sessionId}`]);
  const row = await kit.row(waiting.id);
  expect(row).toMatchObject({
    status: "pending",
    checkoutUrl: waiting.url,
    customerId: null,
    subscriptionId: null,
    subscriptionStatus: null,
    syncError: false,
  });
  expect(row.checkoutRequest).toMatchObject({ mode: "subscription", client_reference_id: waiting.id });

  from = stripe.mark();
  const err = await failure(refreshOrg(kit.deps(), waiting.id, { portal: true }));
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "plan_not_subscribed",
    message: "there is no subscription to manage yet",
  });
  expect(stripe.trail(from)).toEqual([`GET checkout/sessions/${waiting.sessionId}`]);
  // A refusal of the choice isn't a failed sync.
  expect(await kit.row(waiting.id)).toMatchObject({ status: "pending", syncError: false });

  // The Checkout ran out at Stripe: the row expires, its request is cleared, its booked lab node ends.
  const node = await requestedNode(waiting.org.user.tenantId, waiting.id);
  sessions.get(waiting.sessionId)!.status = "expired";
  expect(await refreshOrg(kit.deps(), waiting.id)).toEqual({ url: null });
  const expired = await kit.row(waiting.id);
  expect(expired).toMatchObject({ status: "expired", checkoutUrl: null, syncError: false });
  expect(expired.checkoutRequest).toEqual({});
  expect(await nodeStatus(node)).toBe("ended");
});

/** Breaks one thing at the double and gives back how to mend it. */
type Break = (sub: Obj, session: Obj) => () => void;
const set =
  (target: "sub" | "session", path: string[], value: unknown): Break =>
  (sub, session) => {
    const holder = path.slice(0, -1).reduce((o: Obj, k) => o[k], target === "sub" ? sub : session);
    const key = path.at(-1)!,
      was = holder[key];
    holder[key] = value;
    return () => {
      holder[key] = was;
    };
  };
/** The plan item (index 0) or the pack item (1) of the running plan. */
const item = (i: number, path: string[], value: unknown): Break =>
  set("sub", ["items", "data", String(i), ...path], value);
/** The running plan's lab node item (index 2, added in beforeAll with its row). */
const node = (path: string[], value: unknown): Break => item(2, path, value);

it.each<[string, string, Break, number]>([
  [
    "Checkout binding mismatch",
    "another row in the session's metadata",
    set("session", ["metadata", "academy_org_plan"], randomUUID()),
    1,
  ],
  ["Checkout binding mismatch", "a payment Checkout", set("session", ["mode"], "payment"), 1],
  [
    "subscription binding mismatch",
    "another subscription on the session",
    set("session", ["subscription"], "sub_pin_other"),
    1,
  ],
  [
    "subscription binding mismatch",
    "another row in the subscription's metadata",
    set("sub", ["metadata", "academy_org_plan"], randomUUID()),
    2,
  ],
  ["subscription binding mismatch", "another customer", set("sub", ["customer"], "cus_pin_other"), 2],
  ["subscription price mismatch", "another plan price", item(0, ["price", "unit_amount"], 69901), 2],
  ["subscription price mismatch", "another currency", item(0, ["price", "currency"], "usd"), 2],
  ["subscription price mismatch", "another interval", item(0, ["price", "recurring", "interval"], "year"), 2],
  ["subscription price mismatch", "two plan items", item(0, ["quantity"], 2), 2],
  ["subscription price mismatch", "another pack price", item(1, ["price", "unit_amount"], 10901), 2],
  [
    "subscription add-on mismatch",
    "an add-on item without its row",
    (sub) => {
      sub.items.data.push({
        id: "si_pin_stray",
        quantity: 1,
        price: {
          unit_amount: 250,
          currency: "eur",
          product: "academy_addon_lab_node",
          recurring: { interval: "month" },
        },
        metadata: { academy_addon_item: randomUUID() },
      });
      return () => sub.items.data.pop();
    },
    2,
  ],
  ["subscription add-on mismatch", "an add-on item at another price", node(["price", "unit_amount"], 24901), 2],
  [
    "subscription add-on mismatch",
    "an add-on item at another interval",
    node(["price", "recurring", "interval"], "year"),
    2,
  ],
  ["subscription add-on mismatch", "an add-on item in another currency", node(["price", "currency"], "usd"), 2],
])(
  "%s (%s): 502, nothing written but the sync error, read again once mended",
  async (message, _what, breakIt, reads) => {
    const mend = breakIt(subs.get(live.subId)!, sessions.get(live.sessionId)!);
    const from = stripe.mark();
    const err = await failure(refreshOrg(kit.deps(), live.id));
    mend();
    expect(err).toBeInstanceOf(StripeError);
    expect(err).toMatchObject({ status: 502, message });
    expect(stripe.trail(from)).toEqual(
      [`GET checkout/sessions/${live.sessionId}`, `GET subscriptions/${live.subId}`].slice(0, reads),
    );
    expect(await kit.row(live.id)).toMatchObject({
      status: "active",
      plan: "business",
      amountCents: 2000,
      extraPacks: 1,
      syncError: true,
    });
    await refreshOrg(kit.deps(), live.id);
    expect((await kit.row(live.id)).syncError).toBe(false);
  },
);

it("the plan's own route answers a mismatch with 502 plan_stripe_failed", async () => {
  const mend = set("session", ["mode"], "payment")(subs.get(live.subId)!, sessions.get(live.sessionId)!);
  const r = await call(live.org, "POST", "/v1/admin/plan/sync");
  mend();
  expect(r.statusCode).toBe(502);
  expect(r.json()).toEqual({
    error: "plan_stripe_failed",
    message: "Stripe didn't answer as expected; try again in a moment",
  });
  await refreshOrg(kit.deps(), live.id);
});

it.each<[string, string, (r: Running) => Obj, "server" | "tenant", string | null]>([
  [
    "an invoice naming its subscription under parent",
    "invoice.paid",
    (r) => ({
      id: "in_pin_1",
      parent: { subscription_details: { subscription: r.subId } },
    }),
    "server",
    "organisation plan reconciled",
  ],
  [
    "an invoice naming its subscription",
    "invoice.payment_failed",
    (r) => ({ id: "in_pin_2", subscription: r.subId }),
    "server",
    "organisation plan reconciled",
  ],
  [
    "an invoice whose own subscription field wins over parent",
    "invoice.paid",
    (r) => ({
      id: "in_pin_3",
      subscription: "sub_pin_unknown",
      parent: { subscription_details: { subscription: r.subId } },
    }),
    "server",
    null,
  ],
  ["an invoice without a subscription", "invoice.paid", () => ({ id: "in_pin_4" }), "server", null],
  [
    "the subscription itself",
    "customer.subscription.updated",
    (r) => ({ id: r.subId }),
    "server",
    "organisation plan reconciled",
  ],
  [
    "the Checkout",
    "checkout.session.completed",
    (r) => ({ id: r.sessionId }),
    "server",
    "organisation plan reconciled",
  ],
  [
    "another kind of event",
    "payment_intent.succeeded",
    (r) => ({ id: r.subId, subscription: r.subId }),
    "server",
    null,
  ],
  ["an organisation's own account", "customer.subscription.updated", (r) => ({ id: r.subId }), "tenant", null],
])("a webhook event: %s (%s)", async (_what, type, object, scope, outcome) => {
  const from = stripe.mark();
  const got = await applyOrgEvent(
    kit.deps(),
    { id: `evt_pin_${randomUUID()}`, type, data: { object: object(live) } },
    scope === "server" ? "server" : { tenantId: live.org.user.tenantId },
  );
  expect(got).toBe(outcome);
  expect(stripe.trail(from)).toEqual(
    outcome ? [`GET checkout/sessions/${live.sessionId}`, `GET subscriptions/${live.subId}`] : [],
  );
});
