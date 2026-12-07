/**
 * Pinning tests for a yearly plan moved to a bigger monthly one (the upgrade path of reconcileOrg in
 * billing/subscriptions.ts): the surcharge invoice's calls, keys and forms, the item update with packs kept, dropped
 * or added, a plan without a yearly price, a refused or failing payment, no surcharge, and the row it leaves.
 * Recorder and helpers in subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { refreshOrg, type ReconcileOpts } from "../src/billing/subscriptions.js";
import { HttpError } from "../src/errors.js";
import { StripeError } from "../src/payments/stripe.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type Obj, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, line, pinKit, recordingStripe, type Running } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  600_000,
);
const { subs, invoices, declined, setPlans } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_upgrade",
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
afterEach(() => {
  stripe.answerWith(null);
  declined.clear();
});
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing comes back.
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

const day = 86400;
/** Yearly Business with `packs` packs whose year began 100 days ago: 265 of 365 days are left. */
async function yearly(packs: number) {
  const run = await kit.running({ plan: "business", interval: "year", extraPacks: packs });
  const start = Math.floor(Date.now() / 1000) - 100 * day - 3600;
  const sub = subs.get(run.subId)!;
  Object.assign(sub, {
    current_period_start: start,
    current_period_end: start + 365 * day,
    default_payment_method: "pm_card",
  });
  return { run, sub, end: start + 365 * day, items: (sub.items.data as { id: string }[]).map((i) => i.id) };
}
const to = (plan: "enterprise" | "business", extraPacks: number): ReconcileOpts => ({
  change: { plan, interval: "month", extraPacks },
});
/** The surcharge pro rata by days: the difference of the two yearly totals for 265 of 365 days. */
const surcharge = (fromTotal: number, toTotal: number) => Math.round(((toTotal - fromTotal) * 265) / 365);
const read = (run: Running) => [`GET checkout/sessions/${run.sessionId}`, `GET subscriptions/${run.subId}`];
const priced = (prefix: string, unit: number, product: string, interval: string, quantity: number) => ({
  [`${prefix}[price_data][currency]`]: "eur",
  [`${prefix}[price_data][unit_amount]`]: String(unit),
  [`${prefix}[price_data][recurring][interval]`]: interval,
  [`${prefix}[price_data][product]`]: product,
  [`${prefix}[price_data][tax_behavior]`]: "exclusive",
  [`${prefix}[quantity]`]: String(quantity),
});
/** The invoice the upgrade made for the subscription's customer. */
const invoiceOf = (sub: Obj) => [...invoices.values()].find((i) => i.form.customer === sub.customer)!;

/** Yearly Business with a pack moved to Enterprise monthly with two packs; the upgrade's calls and their results. */
async function upgradeWithPacks() {
  // From 699000 + 130800 a year to Enterprise with two packs: 2490000 + 2 * 106800 a year.
  const { run, sub, end, items } = await yearly(1);
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, to("enterprise", 2));
  const calls = stripe.since(from);
  return { run, sub, end, items, calls, invoice: invoiceOf(sub), schedule: sub.schedule as string };
}

it("packs kept: invoice, item, finalize, pay, then the items, the read, the schedule; one key id", async () => {
  const { run, sub, calls, invoice, schedule } = await upgradeWithPacks();
  expect(calls.map(line)).toEqual([
    ...read(run),
    "POST invoices",
    "POST invoiceitems",
    `POST invoices/${invoice.id}/finalize`,
    `POST invoices/${invoice.id}/pay`,
    `POST subscriptions/${run.subId}`,
    read(run)[1],
    "POST subscription_schedules",
    `POST subscription_schedules/${schedule}`,
    read(run)[1],
  ]);
  const base = calls[2]!.key!.replace(/-invoice$/, "");
  expect(base).toMatch(
    new RegExp(`^org-upgrade-${run.id}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`),
  );
  expect(calls.map((c) => c.key)).toEqual([
    null,
    null,
    `${base}-invoice`,
    `${base}-item`,
    `${base}-finalize`,
    `${base}-pay`,
    null,
    null,
    null,
    null,
    null,
  ]);
  const metadata = {
    "metadata[academy_org_plan]": run.id,
    "metadata[tenant_id]": run.org.user.tenantId,
    "metadata[academy_upgrade_to]": "enterprise",
  };
  expect(calls[2]!.form).toEqual({
    customer: sub.customer,
    collection_method: "charge_automatically",
    auto_advance: "false",
    pending_invoice_items_behavior: "exclude",
    currency: "eur",
    ...metadata,
    default_payment_method: "pm_card",
    "automatic_tax[enabled]": "true",
  });
  expect(calls[3]!.form).toEqual({
    customer: sub.customer,
    invoice: invoice.id,
    quantity: "1",
    ...metadata,
    description: "Academy Enterprise instead of Academy Business for the rest of the paid year: 265 of 365 days",
    "price_data[currency]": "eur",
    "price_data[product]": "academy_org_plan_enterprise",
    "price_data[unit_amount]": String(surcharge(699000 + 130800, 2490000 + 2 * 106800)),
    "price_data[tax_behavior]": "exclusive",
  });
  expect([calls[4]!.form, calls[5]!.form]).toEqual([{ auto_advance: "false" }, {}]);
  expect(invoice.status).toBe("paid");
});

it("packs kept: the items updated without proration, the schedule's phases, the row on the bigger plan", async () => {
  const { run, sub, end, items, calls, schedule } = await upgradeWithPacks();
  const tenantId = run.org.user.tenantId;
  // The bigger plan for the rest of the year: both items keep their ids, Stripe doesn't prorate.
  expect(calls[6]!.form).toEqual({
    "items[0][id]": items[0],
    ...priced("items[0]", 2490000, "academy_org_plan_enterprise", "year", 1),
    "items[1][id]": items[1],
    ...priced("items[1]", 106800, "academy_org_learner_pack", "year", 2),
    proration_behavior: "none",
    cancel_at_period_end: "false",
  });
  const phase = { "metadata[academy_org_plan]": run.id, "metadata[tenant_id]": tenantId };
  expect(calls[8]!.form).toEqual({ from_subscription: run.subId });
  expect(calls[9]!.form).toEqual({
    end_behavior: "release",
    proration_behavior: "none",
    ...phase,
    "phases[0][items][0][price]": `price_${items[0]}`,
    "phases[0][items][0][quantity]": "1",
    "phases[0][items][1][price]": `price_${items[1]}`,
    "phases[0][items][1][quantity]": "2",
    "phases[0][start_date]": String(sub.start_date),
    "phases[0][end_date]": String(end),
    "phases[0][metadata][academy_org_plan]": run.id,
    "phases[0][metadata][tenant_id]": tenantId,
    ...priced("phases[1][items][0]", 249000, "academy_org_plan_enterprise", "month", 1),
    ...priced("phases[1][items][1]", 8900, "academy_org_learner_pack", "month", 2),
    "phases[1][iterations]": "1",
    "phases[1][metadata][academy_org_plan]": run.id,
    "phases[1][metadata][tenant_id]": tenantId,
    "phases[1][proration_behavior]": "none",
    "phases[1][automatic_tax][enabled]": "true",
  });
  // Plan, amount, packs and pack price are the bigger plan's yearly ones; the interval stays yearly.
  const row = await kit.row(run.id);
  expect(row).toMatchObject({
    plan: "enterprise",
    interval: "year",
    amountCents: 2490000,
    extraPacks: 2,
    extraCents: 106800,
    status: "active",
    scheduleId: schedule,
    syncError: false,
  });
  expect(row.pendingChange).toEqual({
    plan: "enterprise",
    interval: "month",
    extraPacks: 2,
    amountCents: 249000,
    extraCents: 8900,
    from: new Date(end * 1000).toISOString(),
    addonUnits: {},
  });
});

it("with the packs dropped: the pack item deleted; the yearly pack price stays on the row", async () => {
  const { run, sub, items } = await yearly(1);
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, to("enterprise", 0));
  const calls = stripe.since(from);
  expect(calls[3]!.form["price_data[unit_amount]"]).toBe(String(surcharge(699000 + 130800, 2490000)));
  expect(calls[6]!.form).toEqual({
    "items[0][id]": items[0],
    ...priced("items[0]", 2490000, "academy_org_plan_enterprise", "year", 1),
    "items[1][id]": items[1],
    "items[1][deleted]": "true",
    proration_behavior: "none",
    cancel_at_period_end: "false",
  });
  expect(sub.items.data).toHaveLength(1);
  // The next term's phase holds the plan alone.
  expect(
    Object.keys(calls[9]!.form)
      .filter((k) => k.startsWith("phases[1][items]"))
      .sort(),
  ).toEqual(Object.keys(priced("phases[1][items][0]", 0, "", "", 0)).sort());
  expect(await kit.row(run.id)).toMatchObject({
    amountCents: 2490000,
    extraPacks: 0,
    extraCents: 106800,
    interval: "year",
  });
});

it("with packs where there were none: a new pack item without an id", async () => {
  const { run, items } = await yearly(0);
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, to("enterprise", 1));
  const calls = stripe.since(from);
  expect(calls[3]!.form["price_data[unit_amount]"]).toBe(String(surcharge(699000, 2490000 + 106800)));
  expect(calls[6]!.form).toEqual({
    "items[0][id]": items[0],
    ...priced("items[0]", 2490000, "academy_org_plan_enterprise", "year", 1),
    ...priced("items[1]", 106800, "academy_org_learner_pack", "year", 1),
    proration_behavior: "none",
    cancel_at_period_end: "false",
  });
  expect(await kit.row(run.id)).toMatchObject({ amountCents: 2490000, extraPacks: 1, extraCents: 106800 });
});

it("to a plan without a yearly price: twelve months of it make its year, and it is still an upgrade now", async () => {
  const sql = ctx.services.sql;
  const [was] = await sql<
    { yearlyCents: number | null }[]
  >`select yearly_cents from pricing_plans where key = 'enterprise'`;
  await sql`update pricing_plans set yearly_cents = null where key = 'enterprise'`;
  try {
    const { run, sub } = await yearly(0);
    const from = stripe.mark();
    await refreshOrg(kit.deps(), run.id, to("enterprise", 0));
    const calls = stripe.since(from);
    expect(calls.map(line).slice(2, 4)).toEqual(["POST invoices", "POST invoiceitems"]);
    expect(calls[3]!.form["price_data[unit_amount]"]).toBe(String(surcharge(699000, 249000 * 12)));
    expect(calls[6]!.form).toMatchObject(priced("items[0]", 249000 * 12, "academy_org_plan_enterprise", "year", 1));
    expect(await kit.row(run.id)).toMatchObject({ plan: "enterprise", interval: "year", amountCents: 249000 * 12 });
    expect(sub.schedule).toBeTruthy();
  } finally {
    await sql`update pricing_plans set yearly_cents = ${was!.yearlyCents} where key = 'enterprise'`;
  }
});

it.each<[string, (sub: Obj) => void]>([
  ["a declined card", (sub) => void declined.add(sub.customer)],
  [
    "a payment Stripe leaves open",
    () =>
      stripe.answerWith((c) => (c.path.endsWith("/pay") ? [200, { id: "in_pin_open", status: "open" }] : undefined)),
  ],
])("not paid (%s): the invoice voided, 409 upgrade_payment_failed, nothing changed", async (_what, refuse) => {
  const { run, sub } = await yearly(0);
  refuse(sub);
  const from = stripe.mark();
  const err = await failure(refreshOrg(kit.deps(), run.id, to("enterprise", 0)));
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "upgrade_payment_failed",
    message: "the surcharge couldn't be charged; check the payment method in the portal",
  });
  const invoice = invoiceOf(sub);
  const calls = stripe.since(from);
  expect(calls.map(line)).toEqual([
    ...read(run),
    "POST invoices",
    "POST invoiceitems",
    `POST invoices/${invoice.id}/finalize`,
    `POST invoices/${invoice.id}/pay`,
    `POST invoices/${invoice.id}/void`,
  ]);
  expect([calls[6]!.key, calls[6]!.form]).toEqual([calls[2]!.key!.replace(/-invoice$/, "-void"), {}]);
  expect(invoice.status).toBe("void");
  expect(sub.schedule ?? null).toBeNull();
  // A refusal of the choice isn't a failed sync.
  expect(await kit.row(run.id)).toMatchObject({
    plan: "business",
    amountCents: 699000,
    pendingChange: null,
    syncError: false,
  });
});

it("a payment failing at Stripe (5xx): the invoice voided, Stripe's error passed on", async () => {
  const { run, sub } = await yearly(0);
  stripe.answerWith((c) =>
    c.path.endsWith("/pay") ? [500, { error: { type: "api_error", message: "Stripe is down" } }] : undefined,
  );
  const from = stripe.mark();
  const err = await failure(refreshOrg(kit.deps(), run.id, to("enterprise", 0)));
  expect(err).toBeInstanceOf(StripeError);
  expect(err).toMatchObject({ status: 500, message: "Stripe POST invoices failed: api_error Stripe is down" });
  expect(stripe.trail(from).slice(-2)).toEqual([
    `POST invoices/${invoiceOf(sub).id}/pay`,
    `POST invoices/${invoiceOf(sub).id}/void`,
  ]);
  expect(await kit.row(run.id)).toMatchObject({ plan: "business", syncError: true });
});

it("nothing left of the year: no surcharge invoice, the items and the schedule only", async () => {
  const { run, sub } = await yearly(0);
  const end = Math.floor(Date.now() / 1000) - 3600;
  Object.assign(sub, { current_period_start: end - 365 * day, current_period_end: end });
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, to("enterprise", 0));
  expect(stripe.trail(from)).toEqual([
    ...read(run),
    `POST subscriptions/${run.subId}`,
    read(run)[1],
    "POST subscription_schedules",
    `POST subscription_schedules/${sub.schedule}`,
    read(run)[1],
  ]);
  expect(invoiceOf(sub)).toBeUndefined();
});

it("a subscription without its current period: 502 after the reads", async () => {
  const { run, sub } = await yearly(0);
  sub.current_period_start = null;
  const from = stripe.mark();
  const err = await failure(refreshOrg(kit.deps(), run.id, to("enterprise", 0)));
  expect(err).toBeInstanceOf(StripeError);
  expect(err).toMatchObject({ status: 502, message: "subscription without a current period" });
  expect(stripe.trail(from)).toEqual(read(run));
});

it("a schedule Stripe makes without a first phase: 502", async () => {
  // Fewer packs, monthly: the change waits for the next term.
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  stripe.answerWith((c) =>
    c.path === "subscription_schedules" ? [200, { id: "sub_sched_pin", phases: [] }] : undefined,
  );
  const from = stripe.mark();
  const err = await failure(refreshOrg(kit.deps(), run.id, to("business", 0)));
  expect(err).toBeInstanceOf(StripeError);
  expect(err).toMatchObject({ status: 502, message: "schedule without a first phase" });
  expect(stripe.trail(from)).toEqual([...read(run), "POST subscription_schedules"]);
});
