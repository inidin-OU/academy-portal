/**
 * Pinning tests for reconcileMolliePurchase (commerce/offers-mollie.ts) on course subscriptions: the mandate check,
 * the subscription made on the first payment's mandate (found again after an uncertain creation), its binding, the
 * later payments with their periods counted from the first one, a voucher's amount changed at Mollie, cancellation
 * (also at once, before the subscription exists), erasure, a subscription ended at Mollie, and the order of the calls
 * to Mollie. They hold today's behaviour so the function can be split and shown unchanged; kit in
 * offers-pin-mollie-kit.ts.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MollieError } from "../src/payments/mollie.js";
import { addInterval, CHARGE_AHEAD_DAYS } from "../src/modules/commerce/offers-mollie.js";
import { localDay } from "../src/time/calendar.js";
import { DAY_MS, STATEMENT as S, eur, line, mollieKit } from "./offers-pin-mollie-kit.js";
import { offerStatements, type Thrown } from "./offers-pin-trace.js";

const kit = mollieKit("pinsub");
beforeAll(() => kit.setUp(), 120000);
afterEach(() => kit.answerWith(null));
afterAll(() => kit.tearDown());

/** Mollie's own zone, the zone of a subscription's startDate. */
const AMSTERDAM = "Europe/Amsterdam";
/** The startDate of a subscription whose first payment was paid at `paidAt`, when that day is still to come. */
const startOf = (paidAt: Date, interval: "month" | "year") =>
  localDay(AMSTERDAM, new Date(addInterval(paidAt, interval, 1).getTime() - CHARGE_AHEAD_DAYS * DAY_MS));
/** The path of a customer's subscriptions, or of one of them. */
const subPath = (customerId: string, subscriptionId?: string) =>
  `customers/${customerId}/subscriptions${subscriptionId ? `/${subscriptionId}` : ""}`;
/** The error as the pins compare it: whether Mollie's, its status and its text. */
const mollieFailure = (err: Thrown | undefined) => [err instanceof MollieError, err?.status, err?.message];

/** A subscription bought by a new buyer, its first payment paid at `paidAt` with a mandate. */
async function paid(interval: "month" | "year", paidAt: Date, voucher?: string) {
  const bought = await kit.checkout(interval, voucher);
  kit.pay(bought.checkoutId, paidAt, { mandateId: "mdt_pin" });
  return bought;
}

/** `paid`, then read once: the subscription exists at the double and on the row. */
async function running(paidAt = new Date()) {
  const bought = await paid("month", paidAt);
  const first = await kit.reconcile(bought.purchaseId);
  expect(first.err).toBeUndefined();
  const subscriptionId = String((await kit.row(bought.purchaseId)).subscriptionId);
  return { ...bought, subscriptionId, path: subPath(bought.customerId, subscriptionId) };
}

it("a paid first payment needs the purchase's mandate: another customer's or none is a 502", async () => {
  const { purchaseId, checkoutId, customerId } = await paid("month", new Date());
  const from = kit.mark();
  kit.payment(checkoutId).customerId = "cst_other";
  const otherCustomer = await kit.reconcile(purchaseId);
  Object.assign(kit.payment(checkoutId), { customerId, mandateId: undefined });
  const noMandate = await kit.reconcile(purchaseId);
  expect([otherCustomer, noMandate].map((r) => mollieFailure(r.err))).toEqual([
    [true, 502, "first payment without the purchase's mandate"],
    [true, 502, "first payment without the purchase's mandate"],
  ]);
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`, `GET payments/${checkoutId}`]);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "pending", subscriptionId: null });
  expect(await kit.paymentsOf(purchaseId)).toEqual([]);
});

it("first payment paid: the subscription is looked for, made on its mandate at payment 1's amount, read with its payments; the voucher's end changes the amount", async () => {
  const code = await kit.voucher({ amountOffCents: 500, currency: "eur", duration: "months", durationMonths: 2 });
  const paidAt = new Date(Date.now() - DAY_MS);
  const { purchaseId, checkoutId, customerId } = await paid("month", paidAt, code);
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  const p = await kit.row(purchaseId);
  const sub = String(p.subscriptionId);
  const list = subPath(customerId);
  const own = (call: string, query: Record<string, string>, key: string | null = null) => ({
    call,
    query,
    key,
    token: kit.token,
  });
  expect(kit.trail(from).map((c) => ({ call: line(c), query: c.query, key: c.key, token: c.token }))).toEqual([
    own(`GET payments/${checkoutId}`, { testmode: "true" }),
    own(`GET ${list}`, { limit: "250", testmode: "true" }),
    own(`POST ${list}`, {}, `course-offer-subscription-${purchaseId}`),
    own(`GET ${list}/${sub}`, { testmode: "true" }),
    own(`GET ${list}/${sub}/payments`, { limit: "250", testmode: "true" }),
  ]);
  // Charged five days before the next period; the voucher (two payments) still applies to payment 1.
  expect(kit.trail(from)[2]?.body).toEqual({
    amount: eur("15.00"),
    interval: "1 month",
    startDate: startOf(paidAt, "month"),
    description: `Pin month · ${purchaseId.slice(0, 8)}`,
    webhookUrl: `${kit.ctx.config.cell.apiUrl}/v1/payments/mollie/offer-webhook/${kit.tenantId}/${purchaseId}`,
    mandateId: "mdt_pin",
    metadata: { academy_offer_purchase: purchaseId, academy_tenant: kit.tenantId },
    profileId: "pfl_seller",
    testmode: true,
  });
  expect(offerStatements(r.sql)).toEqual([S.offer, S.payment, S.subscription, S.paid, S.store]);
  const firstEnd = addInterval(paidAt, "month", 1);
  expect(p).toMatchObject({
    status: "active",
    customerId,
    subscriptionStatus: "active",
    cancelAtPeriodEnd: false,
    accessUntil: firstEnd,
  });
  expect(await kit.paymentsOf(purchaseId)).toEqual([
    {
      providerId: checkoutId,
      paymentIntentId: checkoutId,
      amountCents: 1500,
      currency: "eur",
      periodStart: paidAt,
      periodEnd: firstEnd,
      paidAt,
      refunded: false,
      documentUrl: null,
    },
  ]);
  expect(await kit.audits(purchaseId)).toEqual([
    expect.objectContaining({
      provider: "mollie",
      status: "active",
      subscriptionStatus: "active",
      cancelAtPeriodEnd: false,
      accessUntil: firstEnd.toISOString(),
    }),
  ]);

  // Payment 1 paid at the voucher's amount: payment 2 is the price again, set at Mollie (it has no coupons).
  kit.subscriptionPayments.set(sub, [kit.laterPayment(sub, 1, { amount: eur("15.00") })]);
  const next = kit.mark();
  const again = await kit.reconcile(purchaseId);
  expect(again.err).toBeUndefined();
  expect(kit.trail(next).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${list}/${sub}`,
    `GET ${list}/${sub}/payments`,
    `PATCH ${list}/${sub}`,
  ]);
  expect(kit.trail(next)[3]).toMatchObject({ query: {}, key: null, body: { amount: eur("20.00"), testmode: true } });
  expect(offerStatements(again.sql)).toEqual([S.offer, S.payment, S.payment, S.paid, S.store]);
});

it("a first payment paid long ago: the subscription starts today, as a day in Mollie's zone", async () => {
  const paidAt = new Date(Date.now() - 70 * DAY_MS);
  const { purchaseId } = await paid("month", paidAt);
  const from = kit.mark();
  const before = new Date();
  const r = await kit.reconcile(purchaseId);
  const after = new Date();
  expect(r.err).toBeUndefined();
  const made = kit.trail(from).find((c) => c.method === "POST");
  // fixed clock: the code reads its "now" between these two moments, so its day is the day of one of them
  expect([localDay(AMSTERDAM, before), localDay(AMSTERDAM, after)]).toContain(made?.body?.startDate);
  expect(made?.body).toMatchObject({ amount: eur("20.00"), interval: "1 month" });
  // The paid period is over, but the subscription runs: still active.
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    subscriptionStatus: "active",
    cancelAtPeriodEnd: false,
    accessUntil: addInterval(paidAt, "month", 1),
  });
});

it("a yearly subscription: every 12 months, charged five days before the first year ends", async () => {
  const paidAt = new Date(Date.now() - DAY_MS);
  const { purchaseId } = await paid("year", paidAt);
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).find((c) => c.method === "POST")?.body).toMatchObject({
    amount: eur("20.00"),
    interval: "12 months",
    startDate: startOf(paidAt, "year"),
    description: `Pin year · ${purchaseId.slice(0, 8)}`,
  });
  expect(await kit.row(purchaseId)).toMatchObject({ status: "active", accessUntil: addInterval(paidAt, "year", 1) });
});

it("a subscription made before for the purchase is found by its metadata: none is made again", async () => {
  const { purchaseId, checkoutId, customerId } = await paid("month", new Date());
  const sub = kit.addSubscription({
    customerId,
    amount: eur("20.00"),
    metadata: { academy_offer_purchase: purchaseId, academy_tenant: kit.tenantId },
  });
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  const path = subPath(customerId, sub);
  expect(kit.trail(from).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${subPath(customerId)}`,
    `GET ${path}`,
    `GET ${path}/payments`,
  ]);
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    subscriptionId: sub,
    subscriptionStatus: "active",
  });
});

it.each([
  ["amountRefunded", "20.00"],
  ["amountChargedBack", "20.00"],
  ["amountChargedBack", "0.01"],
] as const)(
  "a first payment reversed with %s = %s: no subscription is made, also on a repeated read",
  async (field, amount) => {
    const { purchaseId, checkoutId, customerId } = await paid("month", new Date());
    kit.payment(checkoutId)[field] = eur(amount);
    const from = kit.mark();
    expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
    expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
    expect(kit.trail(from).map(line)).toEqual([
      `GET payments/${checkoutId}`,
      `GET ${subPath(customerId)}`,
      `GET payments/${checkoutId}`,
      `GET ${subPath(customerId)}`,
    ]);
    expect(await kit.row(purchaseId)).toMatchObject({
      status: "refunded",
      subscriptionId: null,
      subscriptionStatus: null,
      cancelAtPeriodEnd: false,
      accessUntil: null,
    });
    expect(await kit.paymentsOf(purchaseId)).toEqual([
      expect.objectContaining({ providerId: checkoutId, refunded: true }),
    ]);
  },
);

it("a subscription naming another purchase is a 502", async () => {
  const { purchaseId } = await running();
  kit.subscriptionOf(purchaseId).metadata = { academy_offer_purchase: randomUUID(), academy_tenant: kit.tenantId };
  const r = await kit.reconcile(purchaseId);
  expect(mollieFailure(r.err)).toEqual([true, 502, "subscription purchase binding mismatch"]);
});

it("requires the subscription ID and exact price and currency for recurring payments", async () => {
  const { purchaseId, subscriptionId } = await running();
  const tries = [
    kit.laterPayment("sub_other", 1),
    kit.laterPayment(subscriptionId, 1, { subscriptionId: undefined }),
    kit.laterPayment(subscriptionId, 1, { amount: eur("0.01") }),
    kit.laterPayment(subscriptionId, 1, { amount: eur("20.01") }),
    kit.laterPayment(subscriptionId, 1, { amount: { currency: "USD", value: "20.00" } }),
    kit.laterPayment(subscriptionId, 1, { status: "open", paidAt: undefined, amount: eur("99.00") }),
  ];
  const seen: unknown[] = [];
  for (const x of tries) {
    kit.subscriptionPayments.set(subscriptionId, [x]);
    seen.push(mollieFailure((await kit.reconcile(purchaseId)).err));
  }
  expect(seen).toEqual([
    [true, 502, "subscription payment binding mismatch"],
    [true, 502, "subscription payment binding mismatch"],
    [true, 502, "subscription payment price mismatch"],
    [true, 502, "subscription payment price mismatch"],
    [true, 502, "subscription payment price mismatch"],
    [false, undefined, undefined],
  ]);
  expect(await kit.paymentsOf(purchaseId)).toHaveLength(1);
});

it.each([undefined, "not a timestamp"])(
  "requires a provider settlement time on first and later payments (%s)",
  async (stamp) => {
    const first = await paid("month", new Date());
    kit.payment(first.checkoutId).paidAt = stamp;
    expect((await kit.reconcile(first.purchaseId)).err?.message).toBe("paid payment has no valid settlement time");
    expect(await kit.paymentsOf(first.purchaseId)).toEqual([]);
    const active = await running();
    kit.subscriptionPayments.set(active.subscriptionId, [
      kit.laterPayment(active.subscriptionId, 1, { paidAt: stamp }),
    ]);
    expect((await kit.reconcile(active.purchaseId)).err?.message).toBe("paid payment has no valid settlement time");
    expect(await kit.paymentsOf(active.purchaseId)).toHaveLength(1);
  },
);

it("only paid renewals advance the period and access ends at the last unrefunded period", async () => {
  const first = new Date(Date.now() - 70 * DAY_MS);
  const { purchaseId, checkoutId, subscriptionId } = await running(first);
  const paidA = new Date(Date.now() - 37 * DAY_MS);
  const paidC = new Date(Date.now() - 2 * DAY_MS);
  const a = kit.laterPayment(subscriptionId, 1, { paidAt: paidA.toISOString() });
  const b = kit.laterPayment(subscriptionId, 2, { status: "open", paidAt: undefined });
  const c = kit.laterPayment(subscriptionId, 3, { paidAt: paidC.toISOString() });
  // Mollie lists the most recent attempts first. The earlier settlement is on its second page.
  kit.answerWith((call) => {
    if (!call.path.endsWith(`/subscriptions/${subscriptionId}/payments`)) return undefined;
    return call.query.from === a.id
      ? [200, { _embedded: { payments: [a] } }]
      : [
          200,
          {
            _embedded: { payments: [c, b] },
            _links: { next: { href: `https://www.mollie.test/payments?from=${a.id}` } },
          },
        ];
  });
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  const at = (i: number) => addInterval(first, "month", i);
  const periods = async () =>
    (await kit.paymentsOf(purchaseId)).map((x) => [x.providerId, x.periodStart, x.periodEnd, x.paidAt, x.refunded]);
  expect(await periods()).toEqual([
    [checkoutId, first, at(1), first, false],
    [a.id, at(1), at(2), paidA, false],
    [c.id, at(2), at(3), paidC, false],
  ]);
  expect((await kit.row(purchaseId)).accessUntil).toEqual(at(3));
  // Fully refunded: its period gives no access any more.
  c.amountRefunded = eur("20.00");
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect((await periods()).map((x) => x[4])).toEqual([false, false, true]);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "active", accessUntil: at(2) });
});

it("cancelled by the buyer: the running subscription ends at Mollie and is read again; the paid period stays", async () => {
  const { purchaseId, checkoutId, path } = await running();
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId, { cancel: true });
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${path}`,
    `DELETE ${path}`,
    `GET ${path}`,
    `GET ${path}/payments`,
  ]);
  expect(kit.trail(from)[2]).toMatchObject({ query: { testmode: "true" }, body: null, key: null });
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: true,
  });
  expect((await kit.audits(purchaseId)).at(-1)).toMatchObject({
    status: "active",
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: true,
  });
});

it("cancelled at once, before the subscription exists: it is made, then ended at Mollie", async () => {
  const { purchaseId, checkoutId, customerId } = await paid("month", new Date());
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId, { cancel: true });
  expect(r.err).toBeUndefined();
  const sub = String((await kit.row(purchaseId)).subscriptionId);
  const path = subPath(customerId, sub);
  expect(kit.trail(from).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${subPath(customerId)}`,
    `POST ${subPath(customerId)}`,
    `GET ${path}`,
    `DELETE ${path}`,
    `GET ${path}`,
    `GET ${path}/payments`,
  ]);
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    subscriptionId: sub,
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: true,
  });
});

it("erasure with a running subscription: ended at Mollie, no new amount, cancelled, the checkout cleared", async () => {
  const { purchaseId, checkoutId, path } = await running();
  // An amount Mollie would otherwise be told to change.
  kit.subscriptionOf(purchaseId).amount = eur("15.00");
  await kit.ctx.services.sql`update course_offer_purchases set cancel_requested = true where id = ${purchaseId}`;
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${path}`,
    `DELETE ${path}`,
    `GET ${path}`,
    `GET ${path}/payments`,
  ]);
  const after = await kit.row(purchaseId);
  expect(after).toMatchObject({
    status: "cancelled",
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: false,
    checkoutUrl: null,
    cancelRequested: false,
  });
  expect(after.checkoutRequest).toEqual({});
  expect(r.out?.url).toBeNull();
});

it("erased before the subscription exists: none is made, only the first payment is read and kept, cancelled", async () => {
  const { purchaseId, checkoutId } = await paid("month", new Date());
  await kit.ctx.services.sql`update course_offer_purchases set user_id = null where id = ${purchaseId}`;
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`]);
  expect(offerStatements(r.sql)).toEqual([S.offer, S.payment, S.paid, S.store]);
  expect(r.out).toEqual({
    url: null,
    buyer: { name: null, email: null, address: null, country: null, vatId: null },
  });
  const after = await kit.row(purchaseId);
  expect(after).toMatchObject({
    status: "cancelled",
    subscriptionId: null,
    subscriptionStatus: null,
    cancelAtPeriodEnd: false,
    checkoutUrl: null,
    cancelRequested: false,
  });
  expect(after.checkoutRequest).toEqual({});
  expect((await kit.paymentsOf(purchaseId)).map((x) => x.providerId)).toEqual([checkoutId]);
});

it.each([
  ["suspended", 70, "cancelled", false],
  ["completed", 1, "active", true],
] as const)(
  "a subscription %s at Mollie, first paid %i days ago: %s, cancel at period end %s",
  async (state, daysAgo, status, cancelAtPeriodEnd) => {
    const { purchaseId, checkoutId, path } = await running(new Date(Date.now() - daysAgo * DAY_MS));
    kit.subscriptionOf(purchaseId).status = state;
    const from = kit.mark();
    const r = await kit.reconcile(purchaseId);
    expect(r.err).toBeUndefined();
    expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`, `GET ${path}`, `GET ${path}/payments`]);
    expect(await kit.row(purchaseId)).toMatchObject({ status, subscriptionStatus: state, cancelAtPeriodEnd });
  },
);
