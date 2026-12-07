// Pins commerce/offers.ts reconcilePurchase on Stripe for course subscriptions (interval month/year) before the file
// is split: the subscription's state mapped to the purchase's, the paid period taken from the invoice line, when a
// payment is recorded and when not (cancelling, erasing, the billing portal), the binding checks and the purchase
// object changed before them, and the Stripe calls with their forms and keys. Pinned as it is.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reconcilePurchase } from "../src/modules/commerce/offers.js";
import { depsOf, onPurchase } from "./offers-pin-trace.js";
import {
  createOffer,
  pay,
  paymentRows,
  purchaseRow,
  startPurchase,
  stripeDouble,
  stripeShop,
  unix,
  type Started,
  type StripeShop,
} from "./offers-pin-stripe-kit.js";

const double = stripeDouble();
let shop: StripeShop;
beforeAll(async () => {
  shop = await stripeShop(double);
}, 120000);
afterAll(async () => {
  await shop?.ctx.close();
  double.server.close();
});

const started = async (interval: "month" | "year" = "month") =>
  startPurchase(shop, double, await createOffer(shop, interval));
const reconcile = (p: Started, opts: Parameters<typeof reconcilePurchase>[3] = {}) =>
  onPurchase(shop.ctx, shop.owner.user.tenantId, p.id, (tx, row) => reconcilePurchase(tx, row, depsOf(shop.ctx), opts));
/** A subscription paid for the hour around now. */
const paidNow = (p: Started) => {
  const from = unix(Date.now()) - 60,
    until = unix(Date.now()) + 3600;
  return { ...pay(double, p, from, until), from, until };
};
/** The latest invoice replaced by a new paid one of its own id (same period), to see whether it is recorded. */
const newInvoice = (sub: any) => {
  sub.latest_invoice = { ...sub.latest_invoice, id: `in_new_${sub.id}` };
};

describe("reconcilePurchase on Stripe, course subscriptions (pinned)", () => {
  it("a paid subscription: the session, then the subscription expanded; the invoice line's period stored", async () => {
    const p = await started();
    const { invoice, pi, sub, from: start, until } = paidNow(p);
    const from = double.mark();
    const r = await reconcile(p);
    expect(r.err).toBeUndefined();
    expect(r.out).toEqual({ url: p.session.url });
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`, `GET subscriptions/${sub.id}`]);
    expect(double.calls[from + 1]!.form).toEqual({ "expand[0]": "latest_invoice.payment_intent.latest_charge" });
    expect(await paymentRows(shop.ctx, p.id)).toEqual([
      {
        providerId: invoice.id,
        paymentIntentId: pi.id,
        amountCents: 1900,
        currency: "eur",
        periodStart: new Date(start * 1000),
        periodEnd: new Date(until * 1000),
        paidAt: new Date(start * 1000),
        refunded: false,
        documentUrl: "https://invoice.stripe.test/receipt",
      },
    ]);
    const row = await purchaseRow(shop.ctx, p.id);
    expect(row).toMatchObject({
      status: "active",
      subscriptionId: sub.id,
      customerId: `cus_${p.id}`,
      subscriptionStatus: "active",
      cancelAtPeriodEnd: false,
      accessUntil: new Date(until * 1000),
    });
    expect(row.checkoutRequest).toEqual({});
  });

  it("maps the subscription's state: past due active, paused or unpaid or ended cancelled, incomplete pending", async () => {
    const p = await started("year");
    const { sub } = paidNow(p);
    const cases: [Record<string, unknown>, string][] = [
      [{ status: "active", pause_collection: null }, "active"],
      [{ status: "past_due" }, "active"],
      [{ status: "active", pause_collection: { behavior: "void" } }, "cancelled"],
      [{ status: "past_due", pause_collection: { behavior: "void" } }, "cancelled"],
      [{ status: "paused", pause_collection: null }, "cancelled"],
      [{ status: "unpaid" }, "cancelled"],
      [{ status: "incomplete_expired" }, "cancelled"],
      [{ status: "incomplete" }, "pending"],
      [{ status: "trialing" }, "pending"],
    ];
    for (const [state, status] of cases) {
      Object.assign(sub, state);
      const r = await reconcile(p);
      expect(r.err, JSON.stringify(state)).toBeUndefined();
      const row = await purchaseRow(shop.ctx, p.id);
      expect([row.status, row.subscriptionStatus], JSON.stringify(state)).toEqual([status, state.status]);
    }
  });

  it("cancelling sets cancel at period end once, reads again, and records no new invoice", async () => {
    const p = await started();
    const { sub } = paidNow(p);
    expect((await reconcile(p)).err).toBeUndefined();
    newInvoice(sub);
    const from = double.mark();
    expect((await reconcile(p, { cancel: true })).err).toBeUndefined();
    expect(double.trail(from)).toEqual([
      `GET checkout/sessions/${p.session.id}`,
      `GET subscriptions/${sub.id}`,
      `POST subscriptions/${sub.id}`,
      `GET subscriptions/${sub.id}`,
    ]);
    expect(double.calls[from + 2]!.form).toEqual({ cancel_at_period_end: "true" });
    expect(double.calls[from + 2]!.key).toBeNull();
    expect(await paymentRows(shop.ctx, p.id)).toHaveLength(1);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    // Already cancelling: no second request.
    const again = double.mark();
    expect((await reconcile(p, { cancel: true })).err).toBeUndefined();
    expect(double.trail(again)).toEqual([`GET checkout/sessions/${p.session.id}`, `GET subscriptions/${sub.id}`]);
  });

  it("erasure deletes a running subscription, reads it again, records nothing and ends cancelled", async () => {
    const p = await started();
    const { sub } = paidNow(p);
    await shop.ctx.services.sql`update course_offer_purchases set cancel_requested = true where id = ${p.id}`;
    const from = double.mark();
    expect((await reconcile(p)).err).toBeUndefined();
    expect(double.trail(from)).toEqual([
      `GET checkout/sessions/${p.session.id}`,
      `GET subscriptions/${sub.id}`,
      `DELETE subscriptions/${sub.id}`,
      `GET subscriptions/${sub.id}`,
    ]);
    expect(double.calls[from + 2]!.form).toEqual({});
    expect(await paymentRows(shop.ctx, p.id)).toEqual([]);
    const row = await purchaseRow(shop.ctx, p.id);
    expect([row.status, row.subscriptionStatus, row.checkoutUrl, row.cancelRequested]).toEqual([
      "cancelled",
      "canceled",
      null,
      false,
    ]);
    // Ended already: no second delete.
    await shop.ctx.services.sql`update course_offer_purchases set cancel_requested = true where id = ${p.id}`;
    const again = double.mark();
    expect((await reconcile(p)).err).toBeUndefined();
    expect(double.trail(again)).toEqual([`GET checkout/sessions/${p.session.id}`, `GET subscriptions/${sub.id}`]);
  });

  it("the billing portal: a configuration under the account's key, a session back to the purchases", async () => {
    const p = await started();
    const { sub } = paidNow(p);
    expect((await reconcile(p)).err).toBeUndefined();
    newInvoice(sub);
    const [acct] = await shop.ctx.services.sql<{ stripeAccount: string; stripeLive: boolean }[]>`
      select stripe_account, stripe_live from course_offer_purchases where id = ${p.id}`;
    const from = double.mark();
    const r = await reconcile(p, { portal: true });
    expect(r.err).toBeUndefined();
    expect(r.out).toEqual({ url: "https://billing.stripe.test/s" });
    expect(double.trail(from)).toEqual([
      `GET checkout/sessions/${p.session.id}`,
      `GET subscriptions/${sub.id}`,
      "POST billing_portal/configurations",
      "POST billing_portal/sessions",
    ]);
    expect(double.calls[from + 2]!.key).toBe(`course-offer-portal-${acct!.stripeAccount}-${acct!.stripeLive}-v1`);
    expect(double.calls[from + 2]!.form).toEqual({
      "business_profile[headline]": "Academy",
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[subscription_cancel][enabled]": "true",
      "features[subscription_cancel][mode]": "at_period_end",
    });
    expect(double.calls[from + 3]!.key).toBeNull();
    expect(double.calls[from + 3]!.form).toEqual({
      customer: `cus_${p.id}`,
      configuration: "bpc_offerspin",
      return_url: "https://academy.example.test/purchases",
    });
    expect(await paymentRows(shop.ctx, p.id)).toHaveLength(1);
    double.answerWith((c) =>
      c.path === "billing_portal/sessions" ? [200, { id: "bps_bad", url: "http://billing.test" }] : undefined,
    );
    try {
      const bad = await reconcile(p, { portal: true });
      expect([bad.err?.status, bad.err?.message]).toEqual([502, "invalid portal URL"]);
    } finally {
      double.answerWith(null);
    }
  });

  it("binding: another subscription on the purchase is refused before it is read", async () => {
    const p = await started();
    paidNow(p);
    await shop.ctx.services
      .sql`update course_offer_purchases set subscription_id = ${`sub_other_${p.id}`} where id = ${p.id}`;
    const from = double.mark();
    const r = await reconcile(p);
    expect([r.err?.status, r.err?.message]).toEqual([502, "subscription binding mismatch"]);
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`]);
  });

  it("binding: the subscription must name the purchase, its organisation and customer; the row object is set first", async () => {
    const changes: ((sub: any) => void)[] = [
      (sub) => (sub.metadata = { ...sub.metadata, academy_offer_purchase: "other" }),
      (sub) => (sub.metadata = { ...sub.metadata, tenant_id: "other" }),
      (sub) => (sub.customer = "cus_other"),
    ];
    for (const change of changes) {
      const p = await started();
      const { sub } = paidNow(p);
      change(sub);
      const r = await reconcile(p);
      expect([r.err?.status, r.err?.message]).toEqual([502, "subscription purchase binding mismatch"]);
      expect([r.p.subscriptionId, r.p.customerId]).toEqual([sub.id, `cus_${p.id}`]);
      expect(await paymentRows(shop.ctx, p.id)).toEqual([]);
    }
  });

  it("the paid invoice must be complete and match the offer, or the reconciliation fails", async () => {
    const cases: [string, (invoice: any) => void][] = [
      ["incomplete subscription invoice", (i) => (i.lines.has_more = true)],
      ["incomplete subscription invoice", (i) => (i.lines.data = undefined)],
      ["subscription invoice has no matching paid period", (i) => (i.lines.data[0].price.unit_amount = 1)],
      ["subscription invoice has no matching paid period", (i) => (i.lines.data[0].proration = true)],
      ["subscription invoice has no matching paid period", (i) => (i.lines.data[0].quantity = 2)],
      ["subscription invoice has no matching paid period", (i) => (i.lines.data[0].subscription = "sub_x")],
      ["subscription invoice has no matching paid period", (i) => (i.lines.data[0].period.end = 0)],
      ["payment not expanded", (i) => (i.payment_intent = "pi_string")],
      ["invalid paid amount", (i) => (i.amount_paid = -1)],
      ["invalid paid amount", (i) => (i.amount_paid = 19.5)],
    ];
    for (const [message, change] of cases) {
      const p = await started();
      const { invoice } = paidNow(p);
      change(invoice);
      const r = await reconcile(p);
      expect([r.err?.status, r.err?.message], message).toEqual([502, message]);
    }
  });

  it("an unpaid or other-currency invoice is skipped; a credit note for all of it marks the payment refunded", async () => {
    for (const change of [{ status: "open" }, { currency: "usd" }]) {
      const p = await started();
      const { invoice } = paidNow(p);
      Object.assign(invoice, change);
      expect((await reconcile(p)).err).toBeUndefined();
      expect(await paymentRows(shop.ctx, p.id)).toEqual([]);
      expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "active", accessUntil: null });
    }
    const p = await started();
    const { invoice } = paidNow(p);
    invoice.post_payment_credit_notes_amount = 1900;
    expect((await reconcile(p)).err).toBeUndefined();
    expect(await paymentRows(shop.ctx, p.id)).toMatchObject([{ refunded: true }]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "active", accessUntil: null });
  });

  it("without a subscription on the session a recurring purchase stays pending, or expired with its session", async () => {
    const p = await started();
    Object.assign(p.session, { status: "complete", payment_status: "paid" });
    const from = double.mark();
    expect((await reconcile(p)).err).toBeUndefined();
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "pending", subscriptionId: null });
    p.session.status = "expired";
    expect((await reconcile(p)).err).toBeUndefined();
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("expired");
  });

  it("a recurring offer's Checkout must be in subscription mode", async () => {
    const p = await started();
    paidNow(p);
    p.session.mode = "payment";
    const r = await reconcile(p);
    expect([r.err?.status, r.err?.message]).toEqual([502, "Checkout mode mismatch"]);
  });
});
