/**
 * A reversed first Mollie payment stops future charges, including a subscription recovered after an uncertain
 * creation. Cancellation failures remain retryable; partial refunds and other paid periods keep their access.
 */
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MollieError } from "../src/payments/mollie.js";
import { addInterval } from "../src/modules/commerce/offers-mollie.js";
import { offerInvoiceUrls, saleInvoicePdf } from "../src/payments/marketplace-invoices.js";
import { refreshPurchase, sweepCourseOffers } from "../src/modules/commerce/offers.js";
import { eur, line, mollieKit } from "./offers-pin-mollie-kit.js";
import { depsOf } from "./offers-pin-trace.js";

const kit = mollieKit("pinrefund");
beforeAll(() => kit.setUp(), 120000);
afterEach(() => kit.answerWith(null));
afterAll(() => kit.tearDown());

/** A new monthly purchase with its first payment paid; the subscription has not been reconciled yet. */
async function paid() {
  const bought = await kit.checkout("month");
  kit.pay(bought.checkoutId, new Date(), { mandateId: "mdt_refund" });
  return bought;
}

/** A purchase whose subscription is already bound locally and running at Mollie. */
async function running() {
  const bought = await paid();
  expect((await kit.reconcile(bought.purchaseId)).err).toBeUndefined();
  const subscriptionId = String((await kit.row(bought.purchaseId)).subscriptionId);
  return { ...bought, subscriptionId, path: `customers/${bought.customerId}/subscriptions/${subscriptionId}` };
}

it.each([
  ["amountRefunded", "active"],
  ["amountRefunded", "pending"],
  ["amountChargedBack", "active"],
  ["amountChargedBack", "pending"],
] as const)("%s on the first payment cancels a %s subscription only once", async (field, status) => {
  const { purchaseId, checkoutId, path } = await running();
  kit.payment(checkoutId)[field] = eur("20.00");
  Object.assign(kit.subscriptionOf(purchaseId), { status, amount: eur("15.00") });
  const from = kit.mark();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([
    `GET payments/${checkoutId}`,
    `GET ${path}`,
    `DELETE ${path}`,
    `GET ${path}`,
    `GET ${path}/payments`,
    `GET payments/${checkoutId}`,
    `GET ${path}`,
    `GET ${path}/payments`,
  ]);
  expect(kit.subscriptionOf(purchaseId).status).toBe("canceled");
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "refunded",
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: false,
    accessUntil: null,
  });
  expect(await kit.paymentsOf(purchaseId)).toEqual([expect.objectContaining({ refunded: true })]);
});

it.each(["amountRefunded", "amountChargedBack"])(
  "%s after an uncertain creation: recover and cancel the existing subscription, even without a mandate",
  async (field) => {
    const { purchaseId, checkoutId, customerId } = await paid();
    kit.payment(checkoutId)[field] = eur("20.00");
    delete kit.payment(checkoutId).mandateId;
    const subscriptionId = kit.addSubscription({
      customerId,
      amount: eur("20.00"),
      metadata: { academy_offer_purchase: purchaseId, academy_tenant: kit.tenantId },
    });
    const list = `customers/${customerId}/subscriptions`;
    const path = `${list}/${subscriptionId}`;
    const from = kit.mark();
    expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
    expect(kit.trail(from).map(line)).toEqual([
      `GET payments/${checkoutId}`,
      `GET ${list}`,
      `GET ${path}`,
      `DELETE ${path}`,
      `GET ${path}`,
      `GET ${path}/payments`,
    ]);
    expect(await kit.row(purchaseId)).toMatchObject({
      status: "refunded",
      subscriptionId,
      subscriptionStatus: "canceled",
    });
    expect(kit.subscriptionOf(purchaseId).status).toBe("canceled");
  },
);

it("a failed cancellation is reported and retried on the next reconciliation", async () => {
  const { purchaseId, checkoutId, path } = await running();
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  kit.answerWith((c) =>
    c.method === "DELETE" && c.path === path ? [503, { detail: "Cancellation unavailable" }] : undefined,
  );
  const failed = await kit.reconcile(purchaseId);
  expect(failed.err).toBeInstanceOf(MollieError);
  expect((failed.err as MollieError).status).toBe(503);
  expect(kit.subscriptionOf(purchaseId).status).toBe("active");
  expect(await kit.row(purchaseId)).toMatchObject({ status: "active", subscriptionStatus: "active" });
  kit.answerWith(null);
  const from = kit.mark();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect(kit.trail(from).map(line)).toContain(`DELETE ${path}`);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "refunded", subscriptionStatus: "canceled" });
});

it("an uncertain cancellation is recovered without another cancellation or a new subscription", async () => {
  const { purchaseId, checkoutId, path } = await running();
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  kit.answerWith((c) => {
    if (c.method !== "DELETE" || c.path !== path) return undefined;
    kit.subscriptionOf(purchaseId).status = "canceled";
    return [503, { detail: "Cancellation response lost" }];
  });
  expect((await kit.reconcile(purchaseId)).err).toBeInstanceOf(MollieError);
  kit.answerWith(null);
  const from = kit.mark();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`, `GET ${path}`, `GET ${path}/payments`]);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "refunded", subscriptionStatus: "canceled" });
});

it("a partial refund still creates and keeps the subscription", async () => {
  const { purchaseId, checkoutId } = await paid();
  kit.payment(checkoutId).amountRefunded = eur("19.99");
  const from = kit.mark();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect(kit.trail(from).filter((c) => c.method === "POST")).toHaveLength(1);
  expect(kit.trail(from).some((c) => c.method === "DELETE")).toBe(false);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "active", subscriptionStatus: "active" });
  expect(await kit.paymentsOf(purchaseId)).toEqual([expect.objectContaining({ refunded: false })]);
});

it("a refunded first payment ends charges but preserves access from another paid period", async () => {
  const { purchaseId, checkoutId, subscriptionId } = await running();
  const paidAt = new Date(String(kit.payment(checkoutId).paidAt));
  kit.subscriptionPayments.set(subscriptionId, [kit.laterPayment(subscriptionId, 1)]);
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    subscriptionStatus: "canceled",
    cancelAtPeriodEnd: true,
    accessUntil: addInterval(paidAt, "month", 2),
  });
  expect(kit.subscriptionOf(purchaseId).status).toBe("canceled");
  expect(await kit.paymentsOf(purchaseId)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ providerId: checkoutId, refunded: true }),
      expect.objectContaining({ refunded: false, periodEnd: addInterval(paidAt, "month", 2) }),
    ]),
  );
});

it("a refund cannot cancel a subscription belonging to another purchase", async () => {
  const { purchaseId, checkoutId, path } = await running();
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  kit.subscriptionOf(purchaseId).metadata = { academy_offer_purchase: "other", academy_tenant: kit.tenantId };
  const from = kit.mark();
  const result = await kit.reconcile(purchaseId);
  expect(result.err).toBeInstanceOf(MollieError);
  expect((result.err as MollieError).status).toBe(502);
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`, `GET ${path}`]);
});

it("credits a partial chargeback first seen at reconciliation and the remaining refund exactly once", async () => {
  const { purchaseId, checkoutId } = await paid();
  const deps = depsOf(kit.ctx);
  const payment = kit.payment(checkoutId);
  payment.amountChargedBack = eur("0.01");
  await refreshPurchase(deps, kit.tenantId, purchaseId);
  const paymentId = (
    await deps.sql<{ id: string }[]>`select id from course_offer_payments where purchase_id = ${purchaseId}`
  )[0]!.id;
  const documents = () => deps.sql<
    { id: string; number: string; grossCents: number; taxCents: number; correctsNumber: string | null }[]
  >`
    select id, number, gross_cents, tax_cents, corrects_number from marketplace_invoices
    where offer_payment_id = ${paymentId} or corrected_payment_id = ${paymentId} order by number`;
  const [sale, partial] = await documents();
  expect(sale?.grossCents).toBe(2000);
  expect(partial).toMatchObject({ grossCents: -1, correctsNumber: sale!.number });
  payment.amountChargedBack = eur("0.00");
  payment.amountRefunded = eur("20.00");
  await Promise.all([refreshPurchase(deps, kit.tenantId, purchaseId), refreshPurchase(deps, kit.tenantId, purchaseId)]);
  const all = await documents();
  expect(all.map((x) => x.grossCents)).toEqual([2000, -1, -1999]);
  expect(all.reduce((sum, x) => sum + x.taxCents, 0)).toBe(0);
  const latest = all[2]!;
  expect(latest.correctsNumber).toBe(sale!.number);
  expect((await offerInvoiceUrls(deps, [paymentId])).get(paymentId)).toContain(latest.id);
  expect((await saleInvoicePdf(deps, latest.id))?.number).toBe(latest.number);
});

it("the sweep retries a legacy refunded purchase whose subscription still runs", async () => {
  const { purchaseId, checkoutId, path } = await running();
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  await kit.ctx.services.sql`update course_offer_purchases
    set status = 'refunded', synced_at = '-infinity' where id = ${purchaseId}`;
  kit.answerWith((c) =>
    c.method === "DELETE" && c.path === path ? [503, { detail: "Cancellation unavailable" }] : undefined,
  );
  const logged: unknown[] = [];
  const log = {
    error: (obj: unknown) => {
      logged.push(obj);
    },
  };
  await sweepCourseOffers(depsOf(kit.ctx), log);
  expect(logged).toContainEqual({ purchaseId });
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "refunded",
    subscriptionStatus: "active",
    syncError: true,
  });
  kit.answerWith(null);
  await kit.ctx.services.sql`update course_offer_purchases set synced_at = '-infinity' where id = ${purchaseId}`;
  const from = kit.mark();
  await sweepCourseOffers(depsOf(kit.ctx), log);
  expect(kit.trail(from).map(line)).toContain(`DELETE ${path}`);
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "refunded",
    subscriptionStatus: "canceled",
    syncError: false,
  });
});
