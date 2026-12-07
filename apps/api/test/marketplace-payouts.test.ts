// What organisations are owed from marketplace sales, their seller data and the payout runs (ADR 0205).
// Its own file to keep marketplace.test.ts small; these three run in this order (sellers' data after a sale
// set the platform's Stripe account up). Fixtures in marketplace-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  validIban,
  type OrganisationPayoutView,
  type MarketplaceSellerView,
  type MarketplaceStatementView,
} from "@academy/contracts";
import { openConsole } from "../src/crypto/kms.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { markPayout, releaseRun } from "../src/payments/marketplace-runs.js";
import { prepareRun } from "./prepare-run.js";
import {
  createTestApp,
  platformJobRunner,
  runPlatformJob,
  setMarketplace,
  signup,
  type TestContext,
  payoutRuns,
} from "./helpers.js";
import { PLATFORM_WH, marketplaceFixtures } from "./marketplace-fixtures.js";

let ctx: TestContext, stripe: Server;
const { fakeStripe, call, savePayouts, saveMarketplace, prepare, cancel, releaseNow, connectStripe, hook, shop } =
  marketplaceFixtures(() => ctx, "mp-payouts");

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

describe("what organisations are owed from marketplace sales (ADR 0205)", () => {
  it("books each sale with its commission and share, and takes refunds back in proportion", async () => {
    await connectStripe();
    await savePayouts({
      providers: ["stripe"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 1250, fixedCents: 50, providerFeesBy: "platform" },
      holdDays: 21,
      interval: "monthly",
      minimumCents: 0,
      release: "approval",
      refundCommission: "proportional",
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "self_billing",
    });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    const empty = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(empty).toMatchObject({
      sellsThrough: true,
      terms: { saleModel: "resale", commissionBps: 1250, commissionFixedCents: 50, holdDays: 21 },
      balance: { totalCents: 0 },
      entries: [],
    });

    // The order keeps the terms it was opened with.
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string; saleModel: string; paymentProvider: string; commissionBps: number }[]
    >`
      select id, checkout_session_id, sale_model, payment_provider, commission_bps from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({ saleModel: "resale", paymentProvider: "stripe", commissionBps: 1250 });

    // Paid: 49 € with 9 € tax, net 40 €: commission 12.5 % + 0.50 € = 5.50 €, share 34.50 €, held for 21 days.
    const paid = {
      id: order!.checkoutSessionId,
      payment_status: "paid",
      payment_intent: `pi_mp_${order!.id}`,
      amount_total: 4900,
      total_details: { amount_tax: 900 },
      metadata: { order_id: order!.id },
    };
    expect((await hook("checkout.session.completed", paid, PLATFORM_WH)).statusCode).toBe(200);
    await hook("checkout.session.completed", paid, PLATFORM_WH);
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries).toEqual([
      expect.objectContaining({
        kind: "sale",
        item: "Paid course",
        grossCents: 4900,
        taxCents: 900,
        netCents: 4000,
        commissionCents: 550,
        shareCents: 3450,
      }),
    ]);
    expect(st.balance).toMatchObject({ heldCents: 3450, availableCents: 0, totalCents: 3450, commissionCents: 550 });
    expect(new Date(st.entries[0]!.availableAt).getTime()).toBeGreaterThan(Date.now() + 20 * 86_400_000);
    const [ledger] = await ctx.services.sql<
      { kind: string; saleModel: string; commissionCents: number; shareCents: number }[]
    >`
      select kind, sale_model, commission_cents, share_cents from platform_payments where stripe_id = ${order!.checkoutSessionId}`;
    expect(ledger).toMatchObject({
      kind: "organisation_sale",
      saleModel: "resale",
      commissionCents: 550,
      shareCents: 3450,
    });

    // Half refunded, delivered twice: the share and the commission go back in proportion, once.
    const half = {
      id: `ch_${order!.id}`,
      payment_intent: `pi_mp_${order!.id}`,
      amount_refunded: 2450,
      refunded: false,
    };
    await hook("charge.refunded", half, PLATFORM_WH);
    await hook("charge.refunded", half, PLATFORM_WH);
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.filter((e) => e.kind === "refund")).toEqual([
      expect.objectContaining({
        grossCents: -2450,
        taxCents: -450,
        netCents: -2000,
        commissionCents: -275,
        shareCents: -1725,
      }),
    ]);
    expect(st.balance.totalCents).toBe(1725);
    // The rest refunded: nothing is owed any more.
    await hook("charge.refunded", { ...half, amount_refunded: 4900, refunded: true }, PLATFORM_WH);
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance).toMatchObject({ totalCents: 0, commissionCents: 0 });
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("refunded");

    // The organisation's statement is for its admins only.
    expect((await call(buyer, "GET", "/v1/admin/marketplace/statement")).statusCode).toBe(403);
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});

describe("sellers' data (ADR 0205)", () => {
  it("keeps the seller data with tax number and IBAN sealed, says what is missing, and records self-billing", async () => {
    expect(validIban("EE38 2200 2210 2014 5685")).toBe(true);
    expect(validIban("EE38 2200 2210 2014 5686")).toBe(false);
    await savePayouts({
      providers: ["manual"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 0, fixedCents: 0, providerFeesBy: "platform" },
      holdDays: 0,
      interval: "monthly",
      minimumCents: 0,
      release: "approval",
      refundCommission: "proportional",
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "self_billing",
      sellerRequired: ["legal_name", "country", "iban", "iban"],
    });
    await saveMarketplace({ enabled: true, allowOwn: true, allowMarketplace: true, saleModel: "resale" });
    const { owner, buyer } = await shop();
    const url = "/v1/admin/marketplace/seller";

    let v = (await call(owner, "GET", url)).json() as MarketplaceSellerView;
    expect(v).toMatchObject({
      required: ["legal_name", "country", "iban"],
      missing: ["legal_name", "country", "iban"],
      complete: false,
      selfBilling: { needed: true, agreedAt: null },
    });
    expect((await call(owner, "PUT", url, { iban: "EE38 2200 2210 2014 5686" })).statusCode).toBe(400);
    expect((await call(buyer, "GET", url)).statusCode).toBe(403);

    v = (
      await call(owner, "PUT", url, {
        legalName: "Kursanbieter A OÜ",
        country: "ee",
        iban: "EE38 2200 2210 2014 5685",
        taxNumber: "12345678",
        vatNote: "VAT registered",
      })
    ).json() as MarketplaceSellerView;
    expect(v).toMatchObject({
      legalName: "Kursanbieter A OÜ",
      country: "EE",
      ibanHint: "…5685",
      taxNumberHint: "…5678",
      vatNote: "VAT registered",
      missing: [],
      complete: false,
    });
    expect(JSON.stringify(v)).not.toContain("EE382200221020145685");
    const [raw] = await ctx.services.sql<
      { iban: string; taxNumber: string }[]
    >`select iban, tax_number from marketplace_sellers where tenant_id = ${owner.user.tenantId}`;
    expect(raw!.iban).not.toContain("2200221020145685");
    expect(raw!.taxNumber).not.toContain("12345678");
    // The console's copy (ADR 0442): sealed with its own key, which opens nothing else.
    const [copy] = await ctx.services.sql<
      { ibanPlatform: Buffer; taxNumberPlatform: Buffer }[]
    >`select iban_platform, tax_number_platform from marketplace_sellers where tenant_id = ${owner.user.tenantId}`;
    expect(openConsole(ctx.config.consoleKmsKey, copy!.ibanPlatform).replace(/\s/g, "")).toBe("EE382200221020145685");
    expect(openConsole(ctx.config.consoleKmsKey, copy!.taxNumberPlatform)).toBe("12345678");
    const log = await ctx.services.sql<
      { details: { fields: string[] } }[]
    >`select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'marketplace.seller_saved'`;
    expect(log[0]!.details.fields).toEqual(expect.arrayContaining(["iban", "tax_number", "legal_name"]));
    expect(JSON.stringify(log)).not.toContain("5685");

    // Left out stays; the statement and the platform see what is still missing.
    v = (await call(owner, "PUT", url, { vatNote: null })).json() as MarketplaceSellerView;
    expect(v).toMatchObject({ legalName: "Kursanbieter A OÜ", ibanHint: "…5685", vatNote: null });
    expect(
      ((await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView).seller,
    ).toEqual({ complete: false, missing: [], selfBillingNeeded: true });

    v = (await call(owner, "PUT", `${url}/self-billing`, { agree: true })).json() as MarketplaceSellerView;
    expect(v.complete).toBe(true);
    expect(v.selfBilling.agreedAt).not.toBeNull();
    v = (await call(owner, "PUT", `${url}/self-billing`, { agree: false })).json() as MarketplaceSellerView;
    expect(v).toMatchObject({ complete: false, selfBilling: { agreedAt: null } });

    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});

describe("payout runs (ADR 0205)", () => {
  it("prepares a run, withholds organisations without seller data and reminds them, releases, and books paid and failed payouts", async () => {
    await connectStripe();
    // Older runs of other tests out of the way.
    await ctx.services.sql`update marketplace_payout_runs set status = 'cancelled' where status = 'prepared'`;
    await savePayouts({
      providers: ["manual"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 1000, fixedCents: 0, providerFeesBy: "platform" },
      holdDays: 0,
      interval: "monthly",
      minimumCents: 100,
      release: "approval",
      refundCommission: "proportional",
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "self_billing",
      sellerRequired: ["legal_name", "iban"],
      payoutAccount: { name: "Platform Ltd", iban: "EE38 2200 2210 2014 5685", bic: "HABAEE2X" },
    });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    // 59 € gross, 9 € tax: net 50 €, commission 10 % = 5 €, share 45 €, available at once (no hold days).
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_run_${order!.id}`,
        amount_total: 5900,
        total_details: { amount_tax: 900 },
      },
      PLATFORM_WH,
    );

    // Without seller data the organisation is withheld, and the reminder the console asks for reaches its administrators.
    const mailer = ctx.services.mailer as MemoryMailer;
    const before = mailer.sent.length;
    let r = await prepare("manual");
    expect(r.status).toBe("prepared");
    expect(r.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({
      amountCents: 4500,
      status: "withheld",
      withheld: ["legal_name", "iban", "self_billing"],
    });
    expect(await runPlatformJob(ctx, platformJobRunner(ctx), "remind_sellers", { runId: r.id })).toMatchObject({
      status: "done",
    });
    expect(
      mailer.sent.slice(before).some((m) => m.to === owner.user.email.toLowerCase() && /seller data/.test(m.subject)),
    ).toBe(true);
    await expect(prepareRun(ctx.services.sql, null, "manual")).rejects.toMatchObject({ code: "payout_run_open" });
    await cancel(r.id);

    // With the data and the agreement the next run pays it.
    await call(owner, "PUT", "/v1/admin/marketplace/seller", {
      legalName: "Kursanbieter Ä OÜ",
      iban: "DE89 3704 0044 0532 0130 00",
    });
    await call(owner, "PUT", "/v1/admin/marketplace/seller/self-billing", { agree: true });
    r = await prepare("manual");
    const mine = () => r.payouts.find((p) => p.tenantId === owner.user.tenantId)!;
    expect(mine()).toMatchObject({ amountCents: 4500, status: "prepared", statementNumber: null });
    r = await releaseNow(r.id);
    expect(r).toMatchObject({ status: "released" });
    expect(mine()).toMatchObject({ status: "released", statementNumber: expect.stringMatching(/^MP-\d{4}-\d{6}$/) });
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(0);
    expect(st.entries[0]).toMatchObject({ kind: "payout", shareCents: -4500 });

    // The organisation sees its payout and downloads its statement.
    const payouts = (
      (await call(owner, "GET", "/v1/admin/marketplace/payouts")).json() as { payouts: OrganisationPayoutView[] }
    ).payouts;
    expect(payouts[0]).toMatchObject({
      amountCents: 4500,
      status: "released",
      statementNumber: mine().statementNumber,
    });
    const pdf = await call(owner, "GET", `/v1/admin/marketplace/payouts/${mine().id}/statement.pdf`);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    const second = await signup(ctx.app);
    expect((await call(second, "GET", `/v1/admin/marketplace/payouts/${mine().id}/statement.pdf`)).statusCode).toBe(
      404,
    );

    // A failed transfer is booked back and paid again with the next run.
    await markPayout(ctx.services.sql, mine().id, false, "IBAN closed", null);
    r = (await payoutRuns(ctx.services.sql)).find((x) => x.id === r.id)!;
    expect(mine()).toMatchObject({ status: "failed", failedReason: "IBAN closed" });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.availableCents).toBe(4500);
    r = await prepare("manual");
    expect(mine()).toMatchObject({ amountCents: 4500, status: "prepared" });
    r = await releaseNow(r.id);
    await markPayout(ctx.services.sql, mine().id, true, undefined, null);
    r = (await payoutRuns(ctx.services.sql)).find((x) => x.id === r.id)!;
    expect(mine()).toMatchObject({ status: "paid", paidAt: expect.any(String) });
    await expect(markPayout(ctx.services.sql, mine().id, true, undefined, null)).rejects.toMatchObject({
      code: "payout_not_released",
    });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });

  it("releases every entry up to the run's cutoff, to the microsecond (ADR 0520)", async () => {
    const { sql } = ctx.services;
    const tenantId = (await signup(ctx.app)).user.tenantId;
    // A cutoff and an entry of the same millisecond: read into JavaScript the cutoff would end at
    // .123 and the entry at .123400 would stay out; one after the cutoff stays out by right.
    const [run] = await sql<{ id: string }[]>`
      insert into marketplace_payout_runs (provider, cutoff) values ('manual', '2026-11-30 10:00:00.123456+00') returning id`;
    const [payout] = await sql<{ id: string }[]>`
      insert into marketplace_payouts (run_id, tenant_id, amount_cents, currency, status)
      values (${run!.id}, ${tenantId}, 300, 'eur', 'prepared') returning id`;
    await sql`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency, available_at) values
      (${tenantId}, 'adjustment', ${`cutoff-in:${tenantId}`}, 300, 'eur', '2026-11-30 10:00:00.123400+00'),
      (${tenantId}, 'adjustment', ${`cutoff-out:${tenantId}`}, 50, 'eur', '2026-11-30 10:00:00.123500+00')`;
    await releaseRun(sql, run!.id, null);
    const entries = await sql<{ sourceId: string; payoutId: string | null }[]>`
      select source_id, payout_id from marketplace_entries where tenant_id = ${tenantId} and kind = 'adjustment' order by source_id`;
    expect(entries).toEqual([
      { sourceId: `cutoff-in:${tenantId}`, payoutId: payout!.id },
      { sourceId: `cutoff-out:${tenantId}`, payoutId: null },
    ]);
    const [released] = await sql<{ status: string; amountCents: number }[]>`
      select status, amount_cents from marketplace_payouts where id = ${payout!.id}`;
    expect(released).toEqual({ status: "released", amountCents: 300 });
  });
});
