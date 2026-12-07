import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for what reconcileOrg (billing/subscriptions.ts) does to a running plan: the Stripe calls in order
 * for a change now, a change for the next term, a new choice, cancelling, resuming and the portal; which action wins
 * when several are asked for (erasing is in subscriptions-pin-erase.test.ts); and the row written before the portal.
 */
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { refreshOrg, type ReconcileOpts } from "../src/billing/subscriptions.js";
import { HttpError } from "../src/errors.js";
import { StripeError } from "../src/payments/stripe.js";
import { type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, pinKit, recordingStripe, type Running } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  500_000,
);
const { subs, schedules, setPlans } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_actions",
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
}, 120000);
afterEach(() => stripe.answerWith(null));
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing comes back.
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

type Change = NonNullable<ReconcileOpts["change"]>;
const businessLess: Change = { plan: "business", interval: "month", extraPacks: 0 };
const enterprise: Change = { plan: "enterprise", interval: "month", extraPacks: 1 };
/** Runs one reconcile and gives its Stripe calls as "METHOD path". */
async function act(run: Running, opts: ReconcileOpts) {
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, opts);
  return stripe.trail(from);
}
const read = (run: Running) => [`GET checkout/sessions/${run.sessionId}`, `GET subscriptions/${run.subId}`];
const item = (i: number, unit: number, product: string, quantity: number) => ({
  [`items[${i}][price_data][currency]`]: "eur",
  [`items[${i}][price_data][unit_amount]`]: String(unit),
  [`items[${i}][price_data][recurring][interval]`]: "month",
  [`items[${i}][price_data][product]`]: product,
  [`items[${i}][price_data][tax_behavior]`]: "exclusive",
  [`items[${i}][quantity]`]: String(quantity),
});

it("a bigger plan now: one update of both items with proration, then the read; the row takes it all", async () => {
  // Business with a pack, monthly: 2000 + 10900. Enterprise with a pack: 4000 + 100.
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  const [planItem, packItem] = (subs.get(run.subId)!.items.data as { id: string }[]).map((i) => i.id);
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, { change: enterprise });
  const calls = stripe.since(from);
  expect(stripe.trail(from)).toEqual([...read(run), `POST subscriptions/${run.subId}`, read(run)[1]]);
  expect(calls[2]!.key).toBeNull();
  expect(calls[2]!.form).toEqual({
    "items[0][id]": planItem,
    ...item(0, 4000, "academy_org_plan_enterprise", 1),
    "items[1][id]": packItem,
    ...item(1, 100, "academy_org_learner_pack", 1),
    proration_behavior: "always_invoice",
    cancel_at_period_end: "false",
  });
  expect(await kit.row(run.id)).toMatchObject({
    plan: "enterprise",
    interval: "month",
    amountCents: 4000,
    extraPacks: 1,
    extraCents: 100,
    pendingChange: null,
    scheduleId: null,
  });
});

describe("for the next term: one schedule, a new choice releases it first, today's plan only withdraws it", () => {
  let run: Running;
  it("a smaller plan: a schedule from the subscription, then its phases, then the read", async () => {
    run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
    const from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, { change: businessLess });
    const schedule = subs.get(run.subId)!.schedule as string;
    const calls = stripe.since(from);
    expect(stripe.trail(from)).toEqual([
      ...read(run),
      "POST subscription_schedules",
      `POST subscription_schedules/${schedule}`,
      read(run)[1],
    ]);
    expect(calls[2]!.form).toEqual({ from_subscription: run.subId });
    expect(calls.map((c) => c.key)).toEqual([null, null, null, null, null]);
    const end = subs.get(run.subId)!.current_period_end as number;
    expect(await kit.row(run.id)).toMatchObject({ plan: "business", extraPacks: 1, scheduleId: schedule });
    expect((await kit.row(run.id)).pendingChange).toEqual({
      plan: "business",
      interval: "month",
      extraPacks: 0,
      amountCents: 2000,
      extraCents: 100,
      from: new Date(end * 1000).toISOString(),
      addonUnits: {},
    });
  });

  it("another smaller plan: the waiting schedule released and read, then a new one", async () => {
    const old = subs.get(run.subId)!.schedule as string;
    const trail = await act(run, { change: { plan: "pro", interval: "month", extraPacks: 0 } });
    const schedule = subs.get(run.subId)!.schedule as string;
    expect(trail).toEqual([
      ...read(run),
      `POST subscription_schedules/${old}/release`,
      read(run)[1],
      "POST subscription_schedules",
      `POST subscription_schedules/${schedule}`,
      read(run)[1],
    ]);
    expect(schedules.get(old)!.status).toBe("released");
    expect((await kit.row(run.id)).pendingChange).toMatchObject({ plan: "pro", amountCents: 1000 });
  });

  it("today's plan again: the waiting schedule released, nothing else", async () => {
    const old = subs.get(run.subId)!.schedule as string;
    const trail = await act(run, { change: { plan: "business", interval: "month", extraPacks: 1 } });
    expect(trail).toEqual([...read(run), `POST subscription_schedules/${old}/release`, read(run)[1]]);
    expect(await kit.row(run.id)).toMatchObject({ pendingChange: null, scheduleId: null, plan: "business" });
    // Once more, with nothing waiting: only the reads.
    expect(await act(run, { change: { plan: "business", interval: "month", extraPacks: 1 } })).toEqual(read(run));
  });

  it("cancelling while a change waits: released first, then cancelled at the period's end; resuming", async () => {
    await refreshOrg(kit.deps(), run.id, { change: businessLess });
    const old = subs.get(run.subId)!.schedule as string;
    let from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, { cancel: true });
    expect(stripe.trail(from)).toEqual([
      ...read(run),
      `POST subscription_schedules/${old}/release`,
      read(run)[1],
      `POST subscriptions/${run.subId}`,
      read(run)[1],
    ]);
    expect(stripe.since(from)[4]!.form).toEqual({ cancel_at_period_end: "true" });
    const end = subs.get(run.subId)!.current_period_end as number;
    expect(await kit.row(run.id)).toMatchObject({
      cancelAtPeriodEnd: true,
      periodEnd: new Date(end * 1000),
      pendingChange: null,
      scheduleId: null,
    });
    from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, { resume: true });
    expect(stripe.trail(from)).toEqual([...read(run), `POST subscriptions/${run.subId}`, read(run)[1]]);
    expect(stripe.since(from)[2]!.form).toEqual({ cancel_at_period_end: "false" });
    expect((await kit.row(run.id)).cancelAtPeriodEnd).toBe(false);
  });
});

describe("one action when several are asked for: cancel, then resume, then withdraw, then change", () => {
  let run: Running;
  const all = (change: Change): ReconcileOpts => ({ cancel: true, resume: true, withdrawChange: true, change });
  it("a running plan: cancelling wins over resuming, withdrawing and a change", async () => {
    run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
    const from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, all(enterprise));
    expect(stripe.trail(from)).toEqual([...read(run), `POST subscriptions/${run.subId}`, read(run)[1]]);
    expect(stripe.since(from)[2]!.form).toEqual({ cancel_at_period_end: "true" });
    expect(await kit.row(run.id)).toMatchObject({ cancelAtPeriodEnd: true, plan: "business" });
  });
  it("cancelling a cancelled plan again changes nothing", async () => {
    expect(await act(run, { cancel: true })).toEqual(read(run));
  });
  it("a cancelled plan: resuming wins over withdrawing and a change", async () => {
    const from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, all(enterprise));
    expect(stripe.trail(from)).toEqual([...read(run), `POST subscriptions/${run.subId}`, read(run)[1]]);
    expect(stripe.since(from)[2]!.form).toEqual({ cancel_at_period_end: "false" });
    expect(await kit.row(run.id)).toMatchObject({ cancelAtPeriodEnd: false, plan: "business" });
  });
  it("resuming a running plan isn't taken: withdrawing wins over a change", async () => {
    await refreshOrg(kit.deps(), run.id, { change: businessLess });
    const old = subs.get(run.subId)!.schedule as string;
    const trail = await act(run, { resume: true, withdrawChange: true, change: enterprise });
    expect(trail).toEqual([...read(run), `POST subscription_schedules/${old}/release`, read(run)[1]]);
    expect(await kit.row(run.id)).toMatchObject({ plan: "business", pendingChange: null, scheduleId: null });
  });
  it("a subscription Stripe ended takes none of them", async () => {
    subs.get(run.subId)!.status = "canceled";
    expect(await act(run, all(enterprise))).toEqual(read(run));
    expect(await kit.row(run.id)).toMatchObject({ status: "ended", subscriptionStatus: "canceled", plan: "business" });
  });
});

it("a plan that can't be bought: 409 plan_unavailable after the reads, before anything changes", async () => {
  const run = await kit.running({ plan: "pro", interval: "month" });
  const from = stripe.mark();
  const err = await failure(
    refreshOrg(kit.deps(), run.id, { change: { plan: "free", interval: "month", extraPacks: 0 } }),
  );
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "plan_unavailable",
    message: "this plan can't be bought for this interval",
  });
  expect(stripe.trail(from)).toEqual(read(run));
  // A refusal of the choice isn't a failed sync.
  expect(await kit.row(run.id)).toMatchObject({ plan: "pro", syncError: false });
});

it("the portal: the row written first, then the configuration, then the session; its address back", async () => {
  const run = await kit.running({ plan: "pro", interval: "month" });
  const sql = ctx.services.sql;
  // While Stripe makes the configuration, the reconcile's transaction waits: its last statement shows what ran.
  const waiting: string[] = [];
  stripe.answerWith(async (c) => {
    if (c.path !== "billing_portal/configurations") return undefined;
    const rows = await sql<{ query: string }[]>`select query from pg_stat_activity
      where datname = current_database() and state = 'idle in transaction' and pid <> pg_backend_pid()
      and query like 'update organisation_subscriptions set status = $1%'`;
    waiting.push(...rows.map((r) => r.query));
    return undefined;
  });
  const from = stripe.mark();
  expect(await refreshOrg(kit.deps(), run.id, { portal: true })).toEqual({ url: "https://billing.stripe.test/org" });
  const calls = stripe.since(from);
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    ...read(run),
    "POST billing_portal/configurations",
    "POST billing_portal/sessions",
  ]);
  const update = "update organisation_subscriptions set status = $1, subscription_status = $2";
  expect(waiting.some((q) => q.startsWith(update))).toBe(true);
  expect([calls[2]!.key, calls[2]!.form]).toEqual([
    "org-portal-acct_platform-false-v1",
    {
      "business_profile[headline]": "Academy",
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[customer_update][enabled]": "true",
      "features[customer_update][allowed_updates][0]": "address",
      "features[customer_update][allowed_updates][1]": "tax_id",
      "features[customer_update][allowed_updates][2]": "name",
      "features[customer_update][allowed_updates][3]": "email",
    },
  ]);
  expect([calls[3]!.key, calls[3]!.form]).toEqual([
    null,
    {
      customer: subs.get(run.subId)!.customer,
      configuration: "bpc_org",
      return_url: "https://academy.example.test/admin/plan",
    },
  ]);

  // An address that isn't https: 502, the row only marked.
  stripe.answerWith((c) =>
    c.path === "billing_portal/sessions" ? [200, { id: "bps_pin", url: "http://billing.stripe.test/org" }] : undefined,
  );
  const err = await failure(refreshOrg(kit.deps(), run.id, { portal: true }));
  expect(err).toBeInstanceOf(StripeError);
  expect(err).toMatchObject({ status: 502, message: "invalid portal URL" });
  expect((await kit.row(run.id)).syncError).toBe(true);
});
