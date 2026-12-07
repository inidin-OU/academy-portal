// The marketplace (ADR 0200): the platform's Stripe account, switching the marketplace on with its exceptions,
// the payout settings and terms (ADR 0205), and refunds with their fees. The marketplace's other topics are in
// marketplace-payouts, -connect and -invoices.test.ts; the shared fixtures in marketplace-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AuthResponse, type MarketplaceStatementView, type PaymentSettingsView } from "@academy/contracts";
import { commissionOf, marketplaceSettings, termsFor } from "../src/payments/marketplace.js";
import { addUser, createTestApp, setMarketplace, signup, type TestContext } from "./helpers.js";
import { PLATFORM_KEY, PLATFORM_WH, ORG_WH, marketplaceFixtures } from "./marketplace-fixtures.js";

let ctx: TestContext, stripe: Server;
const {
  sessions,
  fakeStripe,
  call,
  savePayouts,
  saveMarketplace,
  connectStripe,
  saveException,
  removeException,
  hook,
  shop,
} = marketplaceFixtures(() => ctx, "mp");

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  // No `stripe` here: the platform's account comes from the database, as on a server.
  ctx = await createTestApp({
    stripeApiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  await ctx.services.sql`delete from platform_stripe`;
  await ctx.services.platformStripe.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_stripe`;
  await setMarketplace(ctx, { enabled: false });
  await ctx?.close();
  stripe?.close();
});

describe("the platform's Stripe account in the database", () => {
  it("takes the account the admin console sealed, and the platform's webhook only while it is there", async () => {
    expect((await hook("checkout.session.completed", { id: "cs_none" }, PLATFORM_WH)).statusCode).toBe(404);
    await connectStripe({ invoices: true });
    // Sealed: neither key is in the table in plain text.
    const [raw] = await ctx.services.sql<
      { secretKey: Buffer; webhookSecret: Buffer }[]
    >`select secret_key, webhook_secret from platform_stripe`;
    expect(raw!.secretKey.toString("utf8")).not.toContain(PLATFORM_KEY);
    expect(raw!.webhookSecret.toString("utf8")).not.toContain(PLATFORM_WH);
    expect(ctx.config.stripe).toMatchObject({
      secretKey: PLATFORM_KEY,
      webhookSecret: PLATFORM_WH,
      invoices: true,
      automaticTax: false,
    });
    expect((await hook("checkout.session.expired", { id: "cs_unknown" }, PLATFORM_WH)).statusCode).toBe(200);
    await ctx.services.sql`delete from platform_stripe`;
    await ctx.services.platformStripe.refresh();
    expect((await hook("checkout.session.expired", { id: "cs_unknown" }, PLATFORM_WH)).statusCode).toBe(404);
  });
});

describe("the marketplace", () => {
  it("is off until the platform switches it on, and then lets organisations sell through the platform", async () => {
    await connectStripe();
    const { owner, course, buyer } = await shop();

    // Off: the organisation has its own account only, and no fallback to the platform's.
    const off = (await call(owner, "GET", "/v1/admin/payments")).json() as PaymentSettingsView;
    expect(off).toMatchObject({
      source: null,
      route: { allowed: { own: true, marketplace: false }, current: "own", marketplaceReady: true },
    });
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    expect((await call(owner, "PUT", "/v1/admin/payments/route", { route: "marketplace" })).json().error).toBe(
      "payment_route_not_allowed",
    );

    // Switched on by the admin console, with who sells.
    await saveMarketplace({ enabled: true, allowOwn: true, allowMarketplace: true, saleModel: "agency" });

    // Both allowed: the organisation picks; until then its own account (none yet).
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      source: null,
      route: { allowed: { own: true, marketplace: true }, choice: null, current: "own" },
    });
    expect((await call(owner, "PUT", "/v1/admin/payments/route", { route: "marketplace" })).json()).toEqual({
      ok: true,
    });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      source: "marketplace",
      route: { choice: "marketplace", current: "marketplace" },
      invoicePayment: { available: false },
    });
    const checkout = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(checkout.json().checkoutUrl).toContain("checkout.stripe.test");
    expect(sessions.at(-1)!.key).toBe(PLATFORM_KEY);
    // Klarna not turned on for Stripe in the marketplace: kept off Stripe's page.
    expect(sessions.at(-1)!.form.getAll("excluded_payment_method_types[0]")).toEqual(["klarna"]);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toBeNull();
    const [order] = await ctx.services.sql<{ id: string; stripeAccount: string; checkoutSessionId: string }[]>`
      select id, stripe_account, checkout_session_id from orders where course_id = ${course.id}`;
    expect(order!.stripeAccount).toBe("platform");

    // Only the platform's webhook confirms an order taken with the platform's account.
    expect((await call(owner, "PUT", "/v1/admin/payments/route", { route: "own" })).json()).toEqual({ ok: true });
    expect(
      (await call(owner, "PUT", "/v1/admin/payments", { secretKey: "sk_test_orgkey1234567", webhookSecret: ORG_WH }))
        .statusCode,
    ).toBe(200);
    const paid = {
      id: order!.checkoutSessionId,
      payment_status: "paid",
      amount_total: 4900,
      metadata: { order_id: order!.id, tenant_id: owner.user.tenantId },
    };
    expect((await hook("checkout.session.completed", paid, ORG_WH, owner.user.tenantId)).json().outcome).not.toBe(
      "paid",
    );
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("pending");
    expect((await hook("checkout.session.completed", paid, PLATFORM_WH)).statusCode).toBe(200);
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("paid");

    // With its own account chosen, new orders go there, with the organisation's own note on the invoice (ADR 0205).
    const note = "No VAT under the small-business scheme of our country.";
    expect(
      (await call(owner, "PUT", "/v1/admin/payments", { smallBusiness: true, invoiceNote: `  ${note}  ` })).json(),
    ).toEqual({ ok: true });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      smallBusiness: true,
      automaticTax: false,
      invoiceNote: note,
    });
    const other = await addUser(ctx.app, owner, "student");
    await call(other, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    expect(sessions.at(-1)!.key).toBe("sk_test_orgkey1234567");
    expect(sessions.at(-1)!.form.get("invoice_creation[invoice_data][footer]")).toBe(note);
    // The organisation's own Stripe: its dashboard alone decides about Klarna.
    expect(sessions.at(-1)!.form.has("excluded_payment_method_types[0]")).toBe(false);
    // Options without the note keep it; an empty note removes it.
    await call(owner, "PUT", "/v1/admin/payments", { smallBusiness: false });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      smallBusiness: false,
      invoiceNote: note,
    });
    await call(owner, "PUT", "/v1/admin/payments", { invoiceNote: "" });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({ invoiceNote: null });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });

  it("can be the only way, with exceptions for single organisations, and the other way round", async () => {
    const { owner } = await shop();
    const second = await signup(ctx.app);
    // A marketplace only: no own accounts.
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      source: "marketplace",
      route: { allowed: { own: false, marketplace: true }, current: "marketplace" },
    });
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments", { secretKey: "sk_test_orgkey1234567", webhookSecret: ORG_WH })
      ).json().error,
    ).toBe("own_stripe_not_allowed");
    expect((await call(owner, "PUT", "/v1/admin/payments/route", { route: "own" })).json().error).toBe(
      "payment_route_not_allowed",
    );

    // An exception: this organisation may have its own account.
    await saveException(owner.user.tenantId, { allowOwn: true, allowMarketplace: null, note: "Contract of 3 Nov" });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: true, marketplace: true } },
    });
    expect(
      (await call(owner, "PUT", "/v1/admin/payments", { secretKey: "sk_test_orgkey1234567", webhookSecret: ORG_WH }))
        .statusCode,
    ).toBe(200);
    expect((await call(second, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: false, marketplace: true } },
    });

    // The other way round: own accounts by default, the marketplace for one organisation.
    await saveMarketplace({ enabled: true, allowOwn: true, allowMarketplace: false });
    await saveException(second.user.tenantId, { allowOwn: null, allowMarketplace: true });
    expect((await call(second, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: true, marketplace: true } },
    });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: true, marketplace: false }, current: "own" },
      source: "organisation",
    });

    await removeException(second.user.tenantId);
    expect((await call(second, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: true, marketplace: false } },
    });

    // Switched off, exceptions no longer count: own accounts only.
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      route: { allowed: { own: true, marketplace: false } },
    });
  });
});

describe("how marketplace money reaches organisations (ADR 0205)", () => {
  const payouts = {
    providers: ["stripe", "manual", "stripe"],
    stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
    commission: { bps: 1250, fixedCents: 50, providerFeesBy: "platform" },
    holdDays: 21,
    interval: "weekly",
    minimumCents: 2000,
    release: "approval",
    refundCommission: "proportional",
    disputeCostsBy: "organisation",
    claimDays: 60,
    statements: "self_billing",
  };

  it("reads the payout settings the admin console saves", async () => {
    // Every value checked below is set here: a file before this one in the same worker may have saved others
    // (the providers' files save organisation invoices; seen with the mixed order of seed 101, ADR 0538).
    await ctx.services.sql`update platform_marketplace set hold_days = 14, payout_interval = 'monthly',
      payout_release = 'approval', statements = 'self_billing', commission_bps = 0, commission_fixed_cents = 0`;
    expect((await marketplaceSettings(ctx.services.sql)).payouts).toMatchObject({
      holdDays: 14,
      interval: "monthly",
      release: "approval",
      statements: "self_billing",
      commission: { bps: 0, fixedCents: 0 },
    });
    await savePayouts(payouts);
    // Each provider once.
    expect((await marketplaceSettings(ctx.services.sql)).payouts).toEqual({
      ...payouts,
      providers: ["stripe", "manual"],
      sellerRequired: ["legal_name", "address", "country", "tax_number", "iban"],
      payoutAccount: null,
      invoicing: "stripe",
      klarna: [],
      refundLimit: { buyer: 3, organisation: 20, days: 365 },
      issuer: null,
    });
  });

  it("lets one organisation sell on other terms, and works out the terms and the commission", async () => {
    const { owner } = await shop();
    await savePayouts(payouts);
    await saveMarketplace({ enabled: true, allowOwn: true, allowMarketplace: true, saleModel: "agency" });
    await saveException(owner.user.tenantId, {
      allowOwn: null,
      allowMarketplace: null,
      saleModel: "resale",
      commissionBps: 500,
      providers: ["manual"],
      note: "Pilot",
    });

    const m = await marketplaceSettings(ctx.services.sql);
    const [row] = await ctx.services.sql<
      {
        saleModel: "agency" | "resale" | null;
        providers: ("stripe" | "manual")[] | null;
        commissionBps: number | null;
        commissionFixedCents: number | null;
      }[]
    >`
      select sale_model, providers, commission_bps, commission_fixed_cents from organisation_payments where tenant_id = ${owner.user.tenantId}`;
    const terms = termsFor(m, row!);
    expect(terms).toEqual({ saleModel: "resale", providers: ["manual"], commissionBps: 500, commissionFixedCents: 50 });
    expect(termsFor(m, null)).toEqual({
      saleModel: "agency",
      providers: ["stripe", "manual"],
      commissionBps: 1250,
      commissionFixedCents: 50,
    });
    // Platforms without a model book as resale; the commission never exceeds the price.
    expect(termsFor({ saleModel: null, payouts: m.payouts }, null).saleModel).toBe("resale");
    expect(commissionOf(10000, terms)).toBe(550);
    expect(commissionOf(30, terms)).toBe(30);

    // Removing the exception clears its terms too.
    await removeException(owner.user.tenantId);
    const [cleared] = await ctx.services.sql<
      {
        saleModel: "agency" | "resale" | null;
        providers: ("stripe" | "manual")[] | null;
        commissionBps: number | null;
        commissionFixedCents: number | null;
      }[]
    >`
      select sale_model, providers, commission_bps, commission_fixed_cents from organisation_payments where tenant_id = ${owner.user.tenantId}`;
    expect(termsFor(m, cleared!)).toEqual(termsFor(m, null));
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});

describe("refunds with all fees, until someone refunds too often (ADR 0205)", () => {
  it("returns the commission of an organisation's first refunds and keeps it once the limit is reached, the same for all of an order's refunds", async () => {
    await connectStripe();
    await savePayouts({
      providers: ["stripe"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 1000, fixedCents: 0, providerFeesBy: "platform" },
      holdDays: 0,
      interval: "monthly",
      minimumCents: 0,
      release: "approval",
      refundCommission: "proportional",
      refundLimit: { buyer: 0, organisation: 1, days: 30 },
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "self_billing",
    });
    expect((await marketplaceSettings(ctx.services.sql)).payouts.refundLimit).toEqual({
      buyer: 0,
      organisation: 1,
      days: 30,
    });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    const second = await addUser(ctx.app, owner, "student");
    const buy = async (who: AuthResponse) => {
      await call(who, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
      const [o] = await ctx.services.sql<
        { id: string; checkoutSessionId: string }[]
      >`select id, checkout_session_id from orders where course_id = ${course.id} and user_id = ${who.user.id}`;
      await hook(
        "checkout.session.completed",
        {
          id: o!.checkoutSessionId,
          payment_status: "paid",
          payment_intent: `pi_rl_${o!.id}`,
          amount_total: 4900,
          total_details: { amount_tax: 900 },
        },
        PLATFORM_WH,
      );
      return o!.id;
    };
    const first = await buy(buyer);
    const next = await buy(second);
    const refund = (id: string, cents: number) =>
      hook(
        "charge.refunded",
        { id: `ch_rl_${id}`, payment_intent: `pi_rl_${id}`, amount_refunded: cents, refunded: cents >= 4900 },
        PLATFORM_WH,
      );

    // The organisation's first refund: the commission (10 % of 40 € net) comes back with it.
    await refund(first, 4900);
    // Its second within 30 days reaches the limit: this order's refunds keep the commission, also the later part.
    await refund(next, 2450);
    await refund(next, 4900);
    const entries = (
      (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView
    ).entries.filter((e) => e.kind === "refund");
    expect(entries.map((e) => [e.orderId, e.grossCents, e.commissionCents, e.shareCents])).toEqual(
      expect.arrayContaining([
        [first, -4900, -400, -3600],
        [next, -2450, 0, -2000],
        [next, -2450, 0, -2000],
      ]),
    );
    expect(
      await ctx.services
        .sql`select id, refund_fees_kept from orders where id in (${first}, ${next}) order by refund_fees_kept`,
    ).toEqual([
      { id: first, refundFeesKept: false },
      { id: next, refundFeesKept: true },
    ]);
    // The platform keeps the commission of the order refunded past the limit: the organisation pays the whole net price back.
    expect(
      ((await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView).balance,
    ).toMatchObject({ totalCents: -400, commissionCents: 400 });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});
