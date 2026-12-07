// Pins commerce/offers.ts reconcilePurchase on Stripe for single purchases (interval "once") before the file is split:
// the order of the checks, which outcome wins, the prices it accepts, what it stores, which Stripe calls it makes
// with which keys, and the order of its statements. The behaviour is pinned as it is, not as it might better be.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reconcilePurchase } from "../src/modules/commerce/offers.js";
import { depsOf, offerStatements, onPurchase } from "./offers-pin-trace.js";
import {
  auditRows,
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

const started = async () => startPurchase(shop, double, await createOffer(shop, "once"));
const reconcile = (p: Started, opts: Parameters<typeof reconcilePurchase>[3] = {}) =>
  onPurchase(shop.ctx, shop.owner.user.tenantId, p.id, (tx, row) => reconcilePurchase(tx, row, depsOf(shop.ctx), opts));
const paidNow = (p: Started) => pay(double, p, unix(Date.now()) - 60, unix(Date.now()) + 3600);

describe("reconcilePurchase on Stripe, single purchases (pinned)", () => {
  it("a paid Checkout: one expanded read, the payment stored, active, audited once, statements in order", async () => {
    const p = await started();
    const { pi, invoice } = paidNow(p);
    const from = double.mark();
    const r = await reconcile(p);
    expect(r.err).toBeUndefined();
    expect(r.out).toEqual({ url: p.session.url });
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`]);
    expect(double.calls[from]!.form).toEqual({ "expand[0]": "payment_intent.latest_charge", "expand[1]": "invoice" });
    // The merchant check (payment settings shared-locked) runs first of all.
    expect(r.sql[0]).toBe("select tenant_id from payment_settings for share");
    expect(offerStatements(r.sql)).toEqual([
      "select * from course_offers where id = $",
      expect.stringMatching(/^insert into course_offer_payments \(tenant_id,purchase_id,provider_id/),
      expect.stringMatching(/^select max\(period_end\) as until,count\(\*\)::int as n from course_offer_p/),
      expect.stringMatching(/^update course_offer_purchases set status = \$, subscription_id = \$, cus/),
    ]);
    const update = r.sql.findIndex((s) => s.startsWith("update course_offer_purchases set status"));
    expect(r.sql.findIndex((s) => s.startsWith("select pg_advisory_xact_lock(hashtext('audit:'"))).toBeGreaterThan(
      update,
    );
    expect(await paymentRows(shop.ctx, p.id)).toEqual([
      {
        providerId: invoice.id,
        paymentIntentId: pi.id,
        amountCents: 1900,
        currency: "eur",
        periodStart: null,
        periodEnd: null,
        paidAt: new Date(invoice.status_transitions.paid_at * 1000),
        refunded: false,
        documentUrl: "https://invoice.stripe.test/receipt",
      },
    ]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({
      status: "active",
      subscriptionId: null,
      customerId: `cus_${p.id}`,
      subscriptionStatus: null,
      cancelAtPeriodEnd: false,
      accessUntil: null,
      checkoutUrl: p.session.url,
      cancelRequested: false,
      syncError: false,
    });
    expect((await purchaseRow(shop.ctx, p.id)).checkoutRequest).toEqual({});
    const audits = await auditRows(shop.ctx, shop.owner.user.tenantId, p.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(p.buyer.user.id);
    expect(audits[0]!.details).toMatchObject({
      status: "active",
      subscriptionStatus: null,
      cancelAtPeriodEnd: false,
      accessUntil: null,
    });
    // Read again without a change: the payment is upserted, nothing audited.
    expect((await reconcile(p)).err).toBeUndefined();
    expect(await paymentRows(shop.ctx, p.id)).toHaveLength(1);
    expect(await auditRows(shop.ctx, shop.owner.user.tenantId, p.id)).toHaveLength(1);
  });

  it("an open Checkout stays pending and keeps its request; an expired one ends expired and drops it", async () => {
    const p = await started();
    const r = await reconcile(p);
    expect(r.err).toBeUndefined();
    const row = await purchaseRow(shop.ctx, p.id);
    expect(row.status).toBe("pending");
    expect(Object.keys(row.checkoutRequest).length).toBeGreaterThan(0);
    expect(await auditRows(shop.ctx, shop.owner.user.tenantId, p.id)).toHaveLength(0);
    p.session.status = "expired";
    expect((await reconcile(p)).err).toBeUndefined();
    const expired = await purchaseRow(shop.ctx, p.id);
    expect([expired.status, expired.checkoutRequest]).toEqual(["expired", {}]);
    expect(await auditRows(shop.ctx, shop.owner.user.tenantId, p.id)).toHaveLength(1);
  });

  it("a failed payment wins over 'no payment required'; a failed one stores nothing", async () => {
    const p = await started();
    Object.assign(p.session, {
      status: "complete",
      payment_status: "no_payment_required",
      payment_intent: { id: "pi_pinfailed", status: "canceled" },
    });
    expect((await reconcile(p)).err).toBeUndefined();
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("failed");
    expect(await paymentRows(shop.ctx, p.id)).toEqual([]);
    const q = await started();
    Object.assign(q.session, {
      status: "complete",
      payment_status: "unpaid",
      payment_intent: { id: "pi_pinunpaid", status: "requires_payment_method" },
    });
    expect((await reconcile(q)).err).toBeUndefined();
    expect((await purchaseRow(shop.ctx, q.id)).status).toBe("failed");
  });

  it("no payment required: only with a voucher for all of it; then a payment of 0", async () => {
    const p = await started();
    Object.assign(p.session, { status: "complete", payment_status: "no_payment_required", amount_total: 0 });
    const refused = await reconcile(p);
    expect(refused.err?.message).toBe("Checkout price mismatch");
    expect(refused.err?.status).toBe(502);
    await shop.ctx.services.sql`update course_offer_purchases set discount_cents = 1900 where id = ${p.id}`;
    expect((await reconcile(p)).err).toBeUndefined();
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("active");
    expect(await paymentRows(shop.ctx, p.id)).toMatchObject([
      { providerId: p.session.id, paymentIntentId: null, amountCents: 0, refunded: false, documentUrl: null },
    ]);
    // With Stripe's invoice of 0, the payment is the invoice and links it.
    const q = await started();
    await shop.ctx.services.sql`update course_offer_purchases set discount_cents = 1900 where id = ${q.id}`;
    Object.assign(q.session, {
      status: "complete",
      payment_status: "no_payment_required",
      amount_total: 0,
      invoice: { id: `in_zero_${q.id}`, hosted_invoice_url: "https://invoice.stripe.test/zero" },
    });
    expect((await reconcile(q)).err).toBeUndefined();
    expect(await paymentRows(shop.ctx, q.id)).toMatchObject([
      { providerId: `in_zero_${q.id}`, amountCents: 0, documentUrl: "https://invoice.stripe.test/zero" },
    ]);
  });

  it("a paid Checkout must have the offer's price and an expanded payment", async () => {
    for (const change of [{ amount_total: 1800 }, { currency: "usd" }]) {
      const p = await started();
      paidNow(p);
      Object.assign(p.session, change);
      const r = await reconcile(p);
      expect([r.err?.status, r.err?.message]).toEqual([502, "Checkout price mismatch"]);
    }
    for (const pi of ["pi_string", { id: "pi_nocharge", latest_charge: "ch_string" }]) {
      const p = await started();
      paidNow(p);
      p.session.payment_intent = pi;
      const r = await reconcile(p);
      expect([r.err?.status, r.err?.message]).toEqual([502, "payment not expanded"]);
    }
  });

  it("a refunded charge ends refunded; without an invoice the payment is the intent with its receipt", async () => {
    const p = await started();
    const { pi } = paidNow(p);
    pi.latest_charge.refunded = true;
    expect((await reconcile(p)).err).toBeUndefined();
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("refunded");
    expect(await paymentRows(shop.ctx, p.id)).toMatchObject([{ refunded: true }]);
    const q = await started();
    const paid = paidNow(q);
    delete q.session.invoice;
    expect((await reconcile(q)).err).toBeUndefined();
    expect(await paymentRows(shop.ctx, q.id)).toMatchObject([
      {
        providerId: paid.pi.id,
        paymentIntentId: paid.pi.id,
        amountCents: 1900,
        documentUrl: "https://pay.stripe.test/receipt",
      },
    ]);
  });

  it("a refund event reads the intent after the payment is stored and marks that payment refunded", async () => {
    const p = await started();
    const { pi } = paidNow(p);
    expect((await reconcile(p)).err).toBeUndefined();
    // The session keeps its own copy, still unrefunded; Stripe's intent now says refunded.
    p.session.payment_intent = structuredClone(pi);
    pi.latest_charge.refunded = true;
    const from = double.mark();
    const r = await reconcile(p, { refundIntent: pi.id });
    expect(r.err).toBeUndefined();
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`, `GET payment_intents/${pi.id}`]);
    expect(double.calls[from + 1]!.form).toEqual({ "expand[0]": "latest_charge" });
    expect(offerStatements(r.sql)).toEqual([
      "select * from course_offers where id = $",
      expect.stringMatching(/^insert into course_offer_payments/),
      expect.stringMatching(/^update course_offer_payments set refunded = true where purchase_id = \$/),
      expect.stringMatching(/^select max\(period_end\)/),
      expect.stringMatching(/^update course_offer_purchases set status/),
    ]);
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("refunded");
  });

  it("the Checkout must name this purchase, its organisation and the offer's mode", async () => {
    const cases: [string, (s: any) => void][] = [
      ["Checkout purchase binding mismatch", (s) => (s.metadata = { ...s.metadata, academy_offer_purchase: "x" })],
      ["Checkout purchase binding mismatch", (s) => (s.metadata = { ...s.metadata, tenant_id: "x" })],
      ["Checkout mode mismatch", (s) => (s.mode = "subscription")],
    ];
    for (const [message, change] of cases) {
      const p = await started();
      paidNow(p);
      change(p.session);
      const r = await reconcile(p);
      expect([r.err?.status, r.err?.message]).toEqual([502, message]);
      expect(offerStatements(r.sql)).toEqual(["select * from course_offers where id = $"]);
    }
  });

  it.each([true, false])("closes an unopened purchase without a Stripe call (user erased %s)", async (erased) => {
    const p = await started();
    await shop.ctx.services.sql`update course_offer_purchases set checkout_id = null, checkout_url = null,
      cancel_requested = not ${erased}, user_id = case when ${erased} then null else user_id end where id = ${p.id}`;
    const from = double.mark();
    expect((await reconcile(p)).err).toBeUndefined();
    expect((await reconcile(p)).err).toBeUndefined();
    expect(double.trail(from)).toEqual([]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({
      status: "cancelled",
      checkoutId: null,
      checkoutUrl: null,
      checkoutRequest: {},
    });
  });

  it("erasure expires an open Checkout with its own key and ends the purchase cancelled", async () => {
    const p = await started();
    await shop.ctx.services.sql`update course_offer_purchases set cancel_requested = true where id = ${p.id}`;
    const from = double.mark();
    const r = await reconcile(p);
    expect(r.err).toBeUndefined();
    expect(r.out).toEqual({ url: null });
    expect(double.trail(from)).toEqual([
      `GET checkout/sessions/${p.session.id}`,
      `POST checkout/sessions/${p.session.id}/expire`,
    ]);
    expect(double.calls[from + 1]!.key).toBe(`expire-offer-${p.id}`);
    expect(double.calls[from + 1]!.form).toEqual({});
    expect(offerStatements(r.sql)).toEqual([
      "select * from course_offers where id = $",
      expect.stringMatching(/^select max\(period_end\)/),
      expect.stringMatching(/^update course_offer_payments set document_url = null where purchase_id/),
      expect.stringMatching(/^update course_offer_purchases set status/),
    ]);
    const row = await purchaseRow(shop.ctx, p.id);
    expect([row.status, row.checkoutUrl, row.checkoutRequest, row.cancelRequested]).toEqual([
      "cancelled",
      null,
      {},
      false,
    ]);
  });

  it("an erased buyer's paid purchase still stores its payment, without the document link, and ends cancelled", async () => {
    const p = await started();
    paidNow(p);
    await shop.ctx.services.sql`update course_offer_purchases set user_id = null where id = ${p.id}`;
    const from = double.mark();
    expect((await reconcile(p)).err).toBeUndefined();
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${p.session.id}`]);
    expect(await paymentRows(shop.ctx, p.id)).toMatchObject([{ amountCents: 1900, documentUrl: null }]);
    expect((await purchaseRow(shop.ctx, p.id)).status).toBe("cancelled");
    const audits = await auditRows(shop.ctx, shop.owner.user.tenantId, p.id);
    expect(audits.at(-1)!.actorId).toBeNull();
  });

  it("a purchase without a Checkout opens it with its stored request and key before reading it", async () => {
    const p = await started();
    await shop.ctx.services
      .sql`update course_offer_purchases set checkout_id = null, checkout_url = null where id = ${p.id}`;
    const from = double.mark();
    const r = await reconcile(p);
    expect(r.err).toBeUndefined();
    expect(double.trail(from)).toEqual(["POST checkout/sessions", `GET checkout/sessions/${p.session.id}`]);
    expect(double.calls[from]!.key).toBe(`course-offer-${p.id}`);
    expect(double.calls[from]!.form).toMatchObject({ mode: "payment", "metadata[academy_offer_purchase]": p.id });
    expect(offerStatements(r.sql).slice(0, 2)).toEqual([
      "select * from course_offers where id = $",
      expect.stringMatching(/^update course_offer_purchases set checkout_id = \$, checkout_url = \$ wh/),
    ]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({
      status: "pending",
      checkoutId: p.session.id,
      checkoutUrl: p.session.url,
    });
    // Stripe's answer without a safe address: refused before anything is stored.
    await shop.ctx.services
      .sql`update course_offer_purchases set checkout_id = null, checkout_url = null where id = ${p.id}`;
    double.answerWith((c) =>
      c.path === "checkout/sessions" ? [200, { id: "cs_pin", url: "http://x.test" }] : undefined,
    );
    try {
      const mark = double.mark();
      const bad = await reconcile(p);
      expect([bad.err?.status, bad.err?.message]).toEqual([502, "missing Checkout URL"]);
      expect(double.trail(mark)).toEqual(["POST checkout/sessions"]);
    } finally {
      double.answerWith(null);
    }
  });

  it("a purchase made on another Stripe account is refused before anything is read", async () => {
    const p = await started();
    const [kept] = await shop.ctx.services.sql<{ stripeAccount: string; stripeLive: boolean }[]>`
      select stripe_account, stripe_live from course_offer_purchases where id = ${p.id}`;
    const changes = [
      { stripeAccount: "acct_elsewhere", stripeLive: kept!.stripeLive },
      { stripeAccount: kept!.stripeAccount, stripeLive: !kept!.stripeLive },
    ];
    for (const change of changes) {
      await shop.ctx.services.sql`update course_offer_purchases set stripe_account = ${change.stripeAccount},
        stripe_live = ${change.stripeLive} where id = ${p.id}`;
      const from = double.mark();
      const r = await reconcile(p);
      expect([r.err?.statusCode, r.err?.code]).toEqual([409, "offer_account_changed"]);
      expect(double.trail(from)).toEqual([]);
      expect(offerStatements(r.sql)).toEqual([]);
    }
  });
});
