// Pins the rest of commerce/offers.ts before the file is split: which Stripe events reach a purchase (applyOfferEvent),
// refreshPurchase's error mark, the sweep of due purchases and its log line, the merchant checks with their codes
// (merchant, sellingProvider, assertOfferAccountChange, offeredCoursesAvailable, offerView), and the shape of the
// purchase lists for administrators and buyers (purchaseViews). Pinned as it is.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../src/db/client.js";
import {
  applyOfferEvent,
  assertOfferAccountChange,
  merchant,
  offerView,
  offeredCoursesAvailable,
  purchaseViews,
  refreshPurchase,
  sellingProvider,
  sweepCourseOffers,
  type OfferRow,
} from "../src/modules/commerce/offers.js";
import { signup } from "./helpers.js";
import { depsOf, failure } from "./offers-pin-trace.js";
import {
  createOffer,
  pay,
  purchaseRow,
  startPurchase,
  stripeDouble,
  stripeShop,
  unix,
  type StripeShop,
} from "./offers-pin-stripe-kit.js";

const double = stripeDouble();
let shop: StripeShop;
let tenant: string;
beforeAll(async () => {
  shop = await stripeShop(double);
  tenant = shop.owner.user.tenantId;
}, 120000);
afterAll(async () => {
  await shop?.ctx.close();
  double.server.close();
});

const event = (type: string, object: Record<string, unknown>) => ({
  id: `evt_${randomUUID()}`,
  type,
  data: { object },
});
const inTenant = <T>(fn: Parameters<typeof withTenant<T>>[2], tenantId = tenant) =>
  withTenant(shop.ctx.services.sql, { tenantId }, fn);

describe("course offer events, refresh, sweep and merchant checks (pinned)", () => {
  it("applyOfferEvent: the server's account and unrelated or unknown objects are ignored", async () => {
    const deps = depsOf(shop.ctx);
    expect(await applyOfferEvent(deps, event("checkout.session.completed", { id: "cs_x" }), "server")).toBeNull();
    expect(await applyOfferEvent(deps, event("customer.created", { id: "cus_x" }), { tenantId: tenant })).toBeNull();
    expect(
      await applyOfferEvent(deps, event("checkout.session.completed", { id: "cs_unknown" }), { tenantId: tenant }),
    ).toBeNull();
    expect(
      await applyOfferEvent(deps, event("invoice.paid", { id: "in_x", subscription: "sub_unknown" }), {
        tenantId: tenant,
      }),
    ).toBeNull();
  });

  it("applyOfferEvent: a Checkout, an invoice by its parent's subscription and a refund reach their purchase", async () => {
    const deps = depsOf(shop.ctx);
    const once = await startPurchase(shop, double, await createOffer(shop, "once"));
    const { pi } = pay(double, once, unix(Date.now()) - 60, unix(Date.now()) + 3600);
    expect(
      await applyOfferEvent(deps, event("checkout.session.completed", { id: once.session.id }), { tenantId: tenant }),
    ).toBe("course offer reconciled");
    expect((await purchaseRow(shop.ctx, once.id)).status).toBe("active");
    // A refund names the payment intent; the purchase is found through its stored payment.
    once.session.payment_intent = structuredClone(pi);
    pi.latest_charge.refunded = true;
    const from = double.mark();
    expect(
      await applyOfferEvent(deps, event("charge.refunded", { id: "ch_x", payment_intent: pi.id }), {
        tenantId: tenant,
      }),
    ).toBe("course offer reconciled");
    expect(double.trail(from)).toEqual([`GET checkout/sessions/${once.session.id}`, `GET payment_intents/${pi.id}`]);
    expect((await purchaseRow(shop.ctx, once.id)).status).toBe("refunded");

    const monthly = await startPurchase(shop, double, await createOffer(shop, "month"));
    const { sub } = pay(double, monthly, unix(Date.now()) - 60, unix(Date.now()) + 3600);
    expect(
      await applyOfferEvent(deps, event("checkout.session.completed", { id: monthly.session.id }), {
        tenantId: tenant,
      }),
    ).toBe("course offer reconciled");
    sub.status = "past_due";
    const parent = { subscription_details: { subscription: sub.id } };
    expect(
      await applyOfferEvent(deps, event("invoice.payment_failed", { id: "in_y", parent }), { tenantId: tenant }),
    ).toBe("course offer reconciled");
    expect((await purchaseRow(shop.ctx, monthly.id)).subscriptionStatus).toBe("past_due");
    sub.status = "canceled";
    expect(
      await applyOfferEvent(deps, event("customer.subscription.deleted", { id: sub.id }), { tenantId: tenant }),
    ).toBe("course offer reconciled");
    expect((await purchaseRow(shop.ctx, monthly.id)).status).toBe("cancelled");
  });

  it("refreshPurchase: a failure marks the row and is thrown again; an unknown purchase gives null", async () => {
    const deps = depsOf(shop.ctx);
    expect(await refreshPurchase(deps, tenant, randomUUID())).toBeNull();
    const p = await startPurchase(shop, double, await createOffer(shop, "once"));
    pay(double, p, unix(Date.now()) - 60, unix(Date.now()) + 3600);
    p.session.amount_total = 1;
    const err = await failure(refreshPurchase(deps, tenant, p.id));
    expect([err.status, err.message]).toEqual([502, "Checkout price mismatch"]);
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "pending", syncError: true });
    p.session.amount_total = 1900;
    expect(await refreshPurchase(deps, tenant, p.id)).toEqual({ url: p.session.url });
    expect(await purchaseRow(shop.ctx, p.id)).toMatchObject({ status: "active", syncError: false });
    await shop.ctx.services.sql`update course_offer_purchases set user_id = null where id = ${p.id}`;
    expect(await refreshPurchase(deps, tenant, p.id)).toEqual({ url: null });
  });

  it("sweepCourseOffers: due purchases are read again; a failing one is logged by id and the sweep goes on", async () => {
    const good = await startPurchase(shop, double, await createOffer(shop, "once"));
    const bad = await startPurchase(shop, double, await createOffer(shop, "once"));
    await shop.ctx.services
      .sql`update course_offer_purchases set synced_at = 'epoch' where id in ${shop.ctx.services.sql([
      good.id,
      bad.id,
    ])}`;
    await shop.ctx.services
      .sql`update course_offer_purchases set stripe_account = 'acct_elsewhere' where id = ${bad.id}`;
    const logged: [unknown, string][] = [];
    await sweepCourseOffers(depsOf(shop.ctx), { error: (obj, msg) => logged.push([obj, msg]) });
    expect(logged).toContainEqual([{ purchaseId: bad.id }, "course offer reconciliation failed"]);
    expect(logged.filter(([obj]) => (obj as { purchaseId: string }).purchaseId === good.id)).toEqual([]);
    const [rows] = await shop.ctx.services.sql<{ good: boolean; bad: boolean }[]>`
      select bool_or(synced_at > 'epoch' and not sync_error) filter (where id = ${good.id}) as good,
        bool_or(sync_error) filter (where id = ${bad.id}) as bad
      from course_offer_purchases where id in ${shop.ctx.services.sql([good.id, bad.id])}`;
    expect(rows).toEqual({ good: true, bad: true });
    // Back on the shop's account, so the account guard below sees only its own purchases.
    await shop.ctx.services.sql`update course_offer_purchases set stripe_account = (
      select stripe_account from course_offer_purchases where id = ${good.id}) where id = ${bad.id}`;
  });

  it("merchant checks: the organisation's own Stripe, its codes, and the account change guard", async () => {
    const deps = depsOf(shop.ctx);
    const cfg = await inTenant((tx) => merchant(tx, tenant, deps));
    expect(cfg.apiUrl).toBe(shop.ctx.config.stripeApiUrl);
    expect(cfg.secretKey).toBe("sk_test_offerspinabcdefghijkl");
    expect(await inTenant((tx) => sellingProvider(tx, tenant, deps, "month"))).toBe("stripe");
    const bare = await signup(shop.ctx.app);
    const none = await failure(inTenant((tx) => merchant(tx, bare.user.tenantId, deps), bare.user.tenantId));
    expect([none.statusCode, none.code, none.message]).toEqual([
      409,
      "own_stripe_required",
      "connect an identifiable organisation Stripe account",
    ]);
    // A pending purchase on the account keeps it from being replaced; the same account may be saved again.
    const p = await startPurchase(shop, double, await createOffer(shop, "once"));
    const [acct] = await shop.ctx.services.sql<{ stripeAccount: string; stripeLive: boolean }[]>`
      select stripe_account, stripe_live from course_offer_purchases where id = ${p.id}`;
    // Every purchase of the shop on its own account, whatever an earlier case left.
    await shop.ctx.services.sql`update course_offer_purchases set stripe_account = ${acct!.stripeAccount},
      stripe_live = ${acct!.stripeLive} where tenant_id = ${tenant}`;
    const inUse = await failure(inTenant((tx) => assertOfferAccountChange(tx, "acct_elsewhere", acct!.stripeLive)));
    expect([inUse.statusCode, inUse.code]).toEqual([409, "offer_account_in_use"]);
    const live = await failure(inTenant((tx) => assertOfferAccountChange(tx, acct!.stripeAccount, !acct!.stripeLive)));
    expect(live.code).toBe("offer_account_in_use");
    await expect(
      inTenant((tx) => assertOfferAccountChange(tx, acct!.stripeAccount, acct!.stripeLive)),
    ).resolves.toBeUndefined();
  });

  it("offerView and offeredCoursesAvailable", async () => {
    const offer = await createOffer(shop, "once");
    const [row] = await inTenant((tx) => tx<OfferRow[]>`select * from course_offers where id = ${offer.id}`);
    expect(offerView(row!)).toEqual({ id: offer.id, status: "published", ...row!.snapshot });
    expect(Object.keys(offerView(row!))[0]).toBe("id");
    expect(await inTenant((tx) => offeredCoursesAvailable(tx, offer.id))).toHaveLength(1);
    const course = shop.courses[1]!;
    await shop.ctx.services.sql`update courses set listed_publicly = false where id = ${course}`;
    try {
      expect(await inTenant((tx) => offeredCoursesAvailable(tx, offer.id))).toHaveLength(0);
    } finally {
      await shop.ctx.services.sql`update courses set listed_publicly = true where id = ${course}`;
    }
  });

  it("purchaseViews: the administrators' list and the buyer's, with their own fields", async () => {
    const org = { slug: shop.owner.slug, name: "Pin org" };
    const paid = await startPurchase(shop, double, await createOffer(shop, "once"));
    pay(double, paid, unix(Date.now()) - 60, unix(Date.now()) + 3600);
    expect(await refreshPurchase(depsOf(shop.ctx), tenant, paid.id)).toBeTruthy();
    const voucher = (
      await shop.call("POST", "/v1/admin/vouchers", shop.owner.token, { percentOff: 25, appliesTo: "offer" })
    ).json().voucher;
    await shop.ctx.services.sql`update course_offer_purchases set voucher_id = ${voucher.id} where id = ${paid.id}`;
    // A month whose only paid period is over: active in the row, expired in the list.
    const lapsed = await startPurchase(shop, double, await createOffer(shop, "month"));
    pay(double, lapsed, unix(Date.now()) - 7200, unix(Date.now()) - 3600);
    await refreshPurchase(depsOf(shop.ctx), tenant, lapsed.id);
    expect((await purchaseRow(shop.ctx, lapsed.id)).status).toBe("active");

    const admin = await inTenant((tx) => purchaseViews(tx, org));
    const a = admin.find((x) => x.id === paid.id)!;
    expect(Object.keys(a)).toEqual([
      "id",
      "organisation",
      "offer",
      "provider",
      "status",
      "subscriptionStatus",
      "access",
      "accessUntil",
      "cancelAtPeriodEnd",
      "createdAt",
      "syncError",
      "buyer",
      "payments",
      "voucher",
    ]);
    expect(a).toMatchObject({ organisation: org, provider: "stripe", status: "active", access: true });
    expect(a.voucher).toEqual({
      code: voucher.code,
      percentOff: 25,
      amountOffCents: null,
      currency: null,
      duration: "once",
      months: null,
    });
    expect(Object.keys(a.payments[0]!)).toEqual(["id", "amountCents", "currency", "paidAt", "refunded", "documentUrl"]);
    expect(admin.find((x) => x.id === lapsed.id)).toMatchObject({ status: "expired", access: false });

    const mine = await inTenant((tx) => purchaseViews(tx, org, paid.buyer.user.id));
    expect(mine.map((x) => x.id)).toEqual([paid.id]);
    expect(Object.keys(mine[0]!)).toEqual([
      "id",
      "organisation",
      "offer",
      "provider",
      "status",
      "subscriptionStatus",
      "access",
      "accessUntil",
      "cancelAtPeriodEnd",
      "createdAt",
      "syncError",
      "checkoutUrl",
      "payments",
      "voucher",
      "withdrawableUntil",
    ]);
    expect(mine[0]).toMatchObject({ checkoutUrl: null, withdrawableUntil: null });
    const open = await startPurchase(shop, double, await createOffer(shop, "once"));
    expect((await inTenant((tx) => purchaseViews(tx, org, open.buyer.user.id)))[0]!.checkoutUrl).toBe(open.session.url);
    // An erased buyer's payments lose their document links in the list.
    await shop.ctx.services.sql`update course_offer_purchases set user_id = null where id = ${paid.id}`;
    const erased = (await inTenant((tx) => purchaseViews(tx, org))).find((x) => x.id === paid.id)!;
    expect(erased.payments[0]!.documentUrl).toBeNull();
    expect((erased as { buyer?: string | null }).buyer).toBeNull();
  });
});
