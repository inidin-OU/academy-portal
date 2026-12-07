/**
 * Pinning tests for reconcileMolliePurchase (commerce/offers-mollie.ts) on course bundles and on what every purchase
 * passes before its subscription: the billing page refused before anything, a first payment open, failed, expired or
 * cancelled, the binding and price checks, a paid, refunded or charged back bundle, a voucher for all of a bundle,
 * erasure before paying, the statements on the offer tables in order, and refreshPurchase around it (sync_error,
 * Academy's invoices). They hold today's behaviour so the function can be split and shown unchanged; kit in
 * offers-pin-mollie-kit.ts.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { HttpError } from "../src/errors.js";
import { MollieError } from "../src/payments/mollie.js";
import { refreshPurchase } from "../src/modules/commerce/offers.js";
import { DAY_MS, PRICE, STATEMENT as S, WEB, eur, line, mollieKit } from "./offers-pin-mollie-kit.js";
import { depsOf, failure, offerStatements, type Thrown } from "./offers-pin-trace.js";

const kit = mollieKit("pinonce");
beforeAll(() => kit.setUp(), 120000);
afterEach(() => kit.answerWith(null));
afterAll(() => kit.tearDown());

/** The error as the pins compare it: whether Mollie's, its status and its text. */
const mollieFailure = (err: Thrown | undefined) => [err instanceof MollieError, err?.status, err?.message];
/** Where the double sends the buyer to pay a payment. */
const checkoutUrlOf = (paymentId: string) => `https://www.mollie.test/checkout/${paymentId}`;

it("refuses the billing page before anything else: no statement, no call to Mollie", async () => {
  const { purchaseId } = await kit.checkout("once");
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId, { portal: true });
  expect(r.err).toBeInstanceOf(HttpError);
  expect(r.err?.statusCode).toBe(409);
  expect(r.err?.code).toBe("billing_portal_unavailable");
  expect(r.sql).toEqual([]);
  expect(kit.trail(from)).toEqual([]);
});

it.each([
  ["open", "pending", []],
  ["failed", "failed", ["failed"]],
  ["expired", "expired", ["expired"]],
  ["canceled", "expired", ["expired"]],
] as const)("a first payment %s at Mollie leaves the bundle %s", async (mollieStatus, status, audited) => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  kit.payment(checkoutId).status = mollieStatus;
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from)).toEqual([
    {
      method: "GET",
      path: `payments/${checkoutId}`,
      query: { testmode: "true" },
      body: null,
      key: null,
      token: kit.token,
    },
  ]);
  // The row is written on every read; the audit entry only when the status changed.
  expect(offerStatements(r.sql)).toEqual([S.offer, S.paid, S.store]);
  expect(r.out).toEqual({ url: checkoutUrlOf(checkoutId), buyer: null });
  expect(await kit.row(purchaseId)).toMatchObject({
    status,
    accessUntil: null,
    cancelAtPeriodEnd: false,
    subscriptionStatus: null,
    syncError: false,
  });
  expect(await kit.paymentsOf(purchaseId)).toEqual([]);
  expect(await kit.audits(purchaseId)).toEqual(
    (audited as readonly string[]).map((s) =>
      expect.objectContaining({
        provider: "mollie",
        status: s,
        subscriptionStatus: null,
        cancelAtPeriodEnd: false,
        accessUntil: null,
      }),
    ),
  );
});

it("checks the payment's binding before its state, and a paid bundle's price: each a 502 that keeps nothing", async () => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  const p = kit.payment(checkoutId);
  const metadata = p.metadata;
  // Still open: the binding is checked first.
  p.metadata = { academy_offer_purchase: randomUUID(), academy_tenant: kit.tenantId };
  const otherPurchase = await kit.reconcile(purchaseId);
  p.metadata = { academy_offer_purchase: purchaseId, academy_tenant: randomUUID() };
  const otherTenant = await kit.reconcile(purchaseId);
  p.metadata = metadata;
  kit.pay(checkoutId, new Date(), { amount: eur("19.99") });
  const cheaper = await kit.reconcile(purchaseId);
  kit.pay(checkoutId, new Date(), { amount: { currency: "USD", value: "20.00" } });
  const otherCurrency = await kit.reconcile(purchaseId);
  const tries = [otherPurchase, otherTenant, cheaper, otherCurrency];
  expect(tries.map((r) => mollieFailure(r.err))).toEqual([
    [true, 502, "payment purchase binding mismatch"],
    [true, 502, "payment purchase binding mismatch"],
    [true, 502, "payment price mismatch"],
    [true, 502, "payment price mismatch"],
  ]);
  expect(tries.map((r) => offerStatements(r.sql))).toEqual([[S.offer], [S.offer], [S.offer], [S.offer]]);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "pending", syncError: false });
  expect(await kit.paymentsOf(purchaseId)).toEqual([]);
  expect(await kit.audits(purchaseId)).toEqual([]);
});

it("a paid bundle: one payment without a period, active, Mollie's buyer with the user's name; read again unchanged", async () => {
  const { purchaseId, checkoutId, buyer } = await kit.checkout("once");
  const paidAt = new Date(Date.now() - DAY_MS);
  kit.pay(checkoutId, paidAt, { countryCode: "NL" });
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`]);
  expect(offerStatements(r.sql)).toEqual([S.offer, S.payment, S.paid, S.store]);
  const user = await kit.userOf(buyer.user.id);
  expect(r.out).toEqual({
    url: checkoutUrlOf(checkoutId),
    buyer: { name: user.name, email: user.email, address: null, country: "NL", vatId: null },
  });
  const stored = [
    {
      providerId: checkoutId,
      paymentIntentId: checkoutId,
      amountCents: PRICE,
      currency: "eur",
      periodStart: null,
      periodEnd: null,
      paidAt,
      refunded: false,
      documentUrl: null,
    },
  ];
  expect(await kit.paymentsOf(purchaseId)).toEqual(stored);
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    accessUntil: null,
    cancelAtPeriodEnd: false,
    subscriptionId: null,
    subscriptionStatus: null,
    customerId: null,
    cancelRequested: false,
    syncError: false,
    checkoutUrl: checkoutUrlOf(checkoutId),
  });
  const audited = [
    expect.objectContaining({
      provider: "mollie",
      status: "active",
      subscriptionStatus: null,
      cancelAtPeriodEnd: false,
      accessUntil: null,
    }),
  ];
  expect(await kit.audits(purchaseId)).toEqual(audited);
  // Read again: the same statements, the payment kept once, no new audit entry.
  const again = await kit.reconcile(purchaseId);
  expect(again.err).toBeUndefined();
  expect(offerStatements(again.sql)).toEqual([S.offer, S.payment, S.paid, S.store]);
  expect(await kit.paymentsOf(purchaseId)).toEqual(stored);
  expect(await kit.audits(purchaseId)).toEqual(audited);
});

it("a partial refund keeps the bundle active; a full refund makes it refunded", async () => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  kit.pay(checkoutId, new Date(), { amountRefunded: eur("5.00"), details: { consumerName: "C. Onsumer" } });
  const partial = await kit.reconcile(purchaseId);
  expect(partial.err).toBeUndefined();
  // The account holder Mollie names comes before the user's name.
  expect(partial.out?.buyer?.name).toBe("C. Onsumer");
  expect((await kit.row(purchaseId)).status).toBe("active");
  expect((await kit.paymentsOf(purchaseId)).map((x) => x.refunded)).toEqual([false]);
  kit.payment(checkoutId).amountRefunded = eur("20.00");
  const full = await kit.reconcile(purchaseId);
  expect(full.err).toBeUndefined();
  expect((await kit.row(purchaseId)).status).toBe("refunded");
  expect((await kit.paymentsOf(purchaseId)).map((x) => x.refunded)).toEqual([true]);
  expect((await kit.audits(purchaseId)).map((d) => d.status)).toEqual(["active", "refunded"]);
});

it("any chargeback makes a paid bundle refunded", async () => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  kit.pay(checkoutId, new Date(), { amountChargedBack: eur("0.01") });
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect((await kit.row(purchaseId)).status).toBe("refunded");
  expect((await kit.paymentsOf(purchaseId)).map((x) => [x.providerId, x.refunded])).toEqual([[checkoutId, true]]);
  expect((await kit.audits(purchaseId)).map((d) => d.status)).toEqual(["refunded"]);
});

it("a voucher for all of a bundle: free-<id> to the return URL without Mollie, a payment of 0 when the purchase began", async () => {
  const code = await kit.voucher({ percentOff: 100 });
  const from = kit.mark();
  const { purchaseId, checkoutId, buyer } = await kit.checkout("once", code);
  const returnUrl = `${WEB}/purchases?offer=${purchaseId}`;
  // The checkout route opened it and read it at once (refreshPurchase), with Academy's invoice of 0.
  expect(kit.trail(from)).toEqual([]);
  expect(checkoutId).toBe(`free-${purchaseId}`);
  const started = await kit.row(purchaseId);
  expect(started).toMatchObject({ status: "active", checkoutUrl: returnUrl });
  const user = await kit.userOf(buyer.user.id);
  expect(await kit.invoicesOf(purchaseId)).toEqual([
    {
      seller: "organisation",
      grossCents: 0,
      buyerName: user.name,
      buyerEmail: user.email,
      buyerAddress: null,
      buyerCountry: null,
      buyerVatId: null,
      providerId: `free-${purchaseId}`,
    },
  ]);
  // Without its checkout again: the reconciliation opens it itself (ensureMollieCheckout), still without Mollie.
  await kit.ctx.services
    .sql`update course_offer_purchases set checkout_id = null, checkout_url = null where id = ${purchaseId}`;
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from)).toEqual([]);
  expect(offerStatements(r.sql)).toEqual([S.offer, S.openFree, S.payment, S.paid, S.store]);
  expect(r.out).toEqual({
    url: returnUrl,
    buyer: { name: user.name, email: user.email, address: null, country: null, vatId: null },
  });
  expect(await kit.row(purchaseId)).toMatchObject({
    status: "active",
    checkoutId: `free-${purchaseId}`,
    checkoutUrl: returnUrl,
  });
  expect(await kit.paymentsOf(purchaseId)).toEqual([
    {
      providerId: `free-${purchaseId}`,
      paymentIntentId: `free-${purchaseId}`,
      amountCents: 0,
      currency: "eur",
      periodStart: null,
      periodEnd: null,
      paidAt: started.createdAt,
      refunded: false,
      documentUrl: null,
    },
  ]);
});

it.each([
  ["the buyer erased", true],
  ["a cancellation requested", false],
] as const)("%s before any checkout: no payment opened, cancelled, the checkout cleared", async (_, erased) => {
  const { purchaseId } = await kit.unopened();
  expect(await kit.row(purchaseId)).toMatchObject({ status: "pending", checkoutId: null, checkoutUrl: null });
  await kit.ctx.services.sql`update course_offer_purchases
    set user_id = case when ${erased} then null else user_id end, cancel_requested = not ${erased} where id = ${purchaseId}`;
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId);
  expect(r.err).toBeUndefined();
  expect(kit.trail(from)).toEqual([]);
  expect(offerStatements(r.sql)).toEqual([S.offer, S.paid, S.store]);
  expect(r.out).toEqual({ url: null, buyer: null });
  const after = await kit.row(purchaseId);
  expect(after).toMatchObject({
    status: "cancelled",
    checkoutId: null,
    checkoutUrl: null,
    cancelRequested: false,
    accessUntil: null,
    syncError: false,
  });
  expect(after.checkoutRequest).toEqual({});
  expect(await kit.audits(purchaseId)).toEqual([expect.objectContaining({ provider: "mollie", status: "cancelled" })]);
});

it.each([true, false])("closes the open payment before storing cancellation (erasure %s)", async (erasing) => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  if (erasing) await kit.ctx.services.sql`update course_offer_purchases set user_id = null where id = ${purchaseId}`;
  const from = kit.mark();
  const r = await kit.reconcile(purchaseId, { cancel: !erasing });
  expect(r.err).toBeUndefined();
  expect(kit.trail(from).map(line)).toEqual([`GET payments/${checkoutId}`, `DELETE payments/${checkoutId}`]);
  expect(kit.trail(from)[1]?.body).toEqual({ testmode: true });
  expect(await kit.row(purchaseId)).toMatchObject({ status: "cancelled", checkoutUrl: null });
});

it("keeps an unopened purchase pending on refresh and closes it on cancellation without a provider call", async () => {
  const { purchaseId } = await kit.unopened();
  const from = kit.mark();
  expect((await kit.reconcile(purchaseId)).err).toBeUndefined();
  expect((await kit.row(purchaseId)).status).toBe("pending");
  expect((await kit.reconcile(purchaseId, { cancel: true })).err).toBeUndefined();
  expect((await kit.row(purchaseId)).status).toBe("cancelled");
  expect(kit.trail(from)).toEqual([]);
});

it("keeps cancellation retryable when Mollie still has an open first payment", async () => {
  const { purchaseId } = await kit.checkout("once");
  kit.answerWith((call) => (call.method === "DELETE" ? [422, { detail: "processing" }] : undefined));
  const r = await kit.reconcile(purchaseId, { cancel: true });
  expect(mollieFailure(r.err)).toEqual([true, 502, "first payment is still open at Mollie"]);
  expect((await kit.row(purchaseId)).status).toBe("pending");
});

it("refreshPurchase: a failure marks the row's sync_error and is thrown again; nothing else is kept", async () => {
  const { purchaseId, checkoutId } = await kit.checkout("once");
  kit.pay(checkoutId, new Date(), { amount: eur("19.00") });
  const err = await failure(refreshPurchase(depsOf(kit.ctx), kit.tenantId, purchaseId));
  expect(mollieFailure(err)).toEqual([true, 502, "payment price mismatch"]);
  expect(await kit.row(purchaseId)).toMatchObject({ status: "pending", syncError: true });
  expect(await kit.paymentsOf(purchaseId)).toEqual([]);
});

it("refreshPurchase: a paid bundle is stored, then Academy invoices it in the organisation's name to Mollie's buyer", async () => {
  const { purchaseId, checkoutId, buyer } = await kit.checkout("once");
  kit.pay(checkoutId, new Date(), { countryCode: "NL" });
  const out = await refreshPurchase(depsOf(kit.ctx), kit.tenantId, purchaseId);
  const user = await kit.userOf(buyer.user.id);
  expect(out).toEqual({
    url: checkoutUrlOf(checkoutId),
    buyer: { name: user.name, email: user.email, address: null, country: "NL", vatId: null },
  });
  expect(await kit.row(purchaseId)).toMatchObject({ status: "active", syncError: false });
  expect(await kit.invoicesOf(purchaseId)).toEqual([
    {
      seller: "organisation",
      grossCents: PRICE,
      buyerName: user.name,
      buyerEmail: user.email,
      buyerAddress: null,
      buyerCountry: "NL",
      buyerVatId: null,
      providerId: checkoutId,
    },
  ]);
});
