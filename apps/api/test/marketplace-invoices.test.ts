// Academy's own tax rates and invoices for marketplace sales and the yearly sellers' report (ADR 0205). Its own
// file to keep marketplace.test.ts small; fixtures in marketplace-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type SellerReportView, type CommissionInvoiceView } from "@academy/contracts";
import { buyerOf, invoiceSale } from "../src/payments/marketplace-invoices.js";
import { addUser, bearer, createTestApp, setMarketplace, type TestContext } from "./helpers.js";
import { PLATFORM_WH, marketplaceFixtures } from "./marketplace-fixtures.js";

let ctx: TestContext, stripe: Server;
const { sessions, fakeStripe, call, savePayouts, saveMarketplace, saveTaxRates, connectStripe, hook, shop } =
  marketplaceFixtures(() => ctx, "mp-invoices");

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

describe("Academy's own tax rates and invoices (ADR 0205)", () => {
  const settings = (over: Record<string, unknown>) => ({
    providers: ["manual"],
    stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
    commission: { bps: 1000, fixedCents: 0, providerFeesBy: "platform" },
    holdDays: 0,
    interval: "monthly",
    minimumCents: 0,
    release: "approval",
    refundCommission: "proportional",
    disputeCostsBy: "organisation",
    claimDays: 90,
    statements: "organisation_invoices",
    sellerRequired: [],
    invoicing: "academy",
    issuer: { name: "Platform Ltd", address: "Main street 1\n10111 UTC", vatNumber: "EE100000000" },
    ...over,
  });
  const customer = {
    name: "Mia Buyer",
    email: "mia@example.com",
    address: { line1: "Road 2", postal_code: "01067", city: "Dresden", country: "DE" },
    tax_ids: [],
  };

  it("takes the tax by the host's rates from the gross price and issues the buyer's invoice in the seller's name", async () => {
    await connectStripe();
    await saveTaxRates([
      { country: "DE", kind: "course", rateBps: 1900 },
      { country: "*", kind: "*", rateBps: 2400, note: "Standard rate" },
    ]);
    await savePayouts(settings({}));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();

    // Stripe neither taxes nor invoices this sale.
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const form = sessions.at(-1)!.form;
    expect(form.get("invoice_creation[enabled]")).toBeNull();
    expect(form.get("automatic_tax[enabled]")).toBeNull();
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_inv_${order!.id}`,
        amount_total: 4900,
        total_details: { amount_tax: 0 },
        customer_details: customer,
      },
      PLATFORM_WH,
    );

    // A course for a buyer in DE: 19 % in 49 € = 7.82 €; the share is on the net.
    const [o] = await ctx.services.sql<
      { taxCents: number; invoiceNumber: string; shareCents: number }[]
    >`select tax_cents, invoice_number, share_cents from orders where id = ${order!.id}`;
    expect(o).toMatchObject({
      taxCents: 782,
      invoiceNumber: expect.stringMatching(/^INV-\d{4}-\d{5}$/),
      shareCents: Math.round((4900 - 782) * 0.9),
    });
    const [inv] = await ctx.services.sql<
      { seller: string; buyerCountry: string; rateBps: number }[]
    >`select seller, buyer_country, rate_bps from marketplace_invoices where order_id = ${order!.id}`;
    expect(inv).toEqual({ seller: "platform", buyerCountry: "DE", rateBps: 1900 });

    // The buyer opens it from Purchases & invoices, by a signed address, signed in (ADR 0337).
    const doc = (await call(buyer, "GET", `/v1/me/purchases/${order!.id}/document`)).json() as {
      kind: string;
      url: string;
    };
    expect(doc.kind).toBe("invoice");
    const path = new URL(doc.url).pathname + new URL(doc.url).search;
    expect((await ctx.app.inject({ method: "GET", url: path })).statusCode).toBe(401);
    const pdf = await ctx.app.inject({ method: "GET", url: path, headers: bearer(buyer.token) });
    expect(pdf.headers["content-type"], pdf.body.slice(0, 300)).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: path.replace(/sig=[^&]+/, "sig=forged"),
          headers: bearer(buyer.token),
        })
      ).statusCode,
    ).toBe(404);

    // As seller, an organisation that charges no VAT: no tax, its own numbers.
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    await call(owner, "PUT", "/v1/admin/marketplace/seller", {
      country: "EE",
      legalName: "Kursanbieter C OÜ",
      chargesVat: false,
    });
    const other = await addUser(ctx.app, owner, "student");
    await call(other, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [o2] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id} and user_id = ${other.user.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: o2!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_inv_${o2!.id}`,
        amount_total: 4900,
        total_details: { amount_tax: 0 },
        customer_details: customer,
      },
      PLATFORM_WH,
    );
    const [r2] = await ctx.services.sql<
      { taxCents: number; invoiceNumber: string }[]
    >`select tax_cents, invoice_number from orders where id = ${o2!.id}`;
    expect(r2!.taxCents).toBe(0);
    expect(r2!.invoiceNumber).toMatch(new RegExp(`^INV-${owner.slug.toUpperCase().slice(0, 12)}-\\d{4}-00001$`));
    // The payment's webhook twice at once: one invoice, one number drawn, the order carries it.
    await ctx.services.sql`delete from marketplace_invoices where order_id = ${o2!.id}`;
    await ctx.services.sql`update orders set invoice_number = null where id = ${o2!.id}`;
    const counter = async () =>
      (
        await ctx.services.sql<
          { last: number }[]
        >`select last from marketplace_invoice_numbers where scope = ${`org:${owner.user.tenantId}`}`
      )[0]!.last;
    const before = await counter();
    const twiceBuyer = buyerOf({ customer_details: customer });
    await Promise.all([
      invoiceSale(ctx.services.sql, o2!.id, twiceBuyer),
      invoiceSale(ctx.services.sql, o2!.id, twiceBuyer),
    ]);
    const twice = await ctx.services.sql<
      { number: string }[]
    >`select number from marketplace_invoices where order_id = ${o2!.id}`;
    expect(twice).toHaveLength(1);
    expect(await counter()).toBe(before + 1);
    expect(
      (await ctx.services.sql<{ invoiceNumber: string }[]>`select invoice_number from orders where id = ${o2!.id}`)[0]!
        .invoiceNumber,
    ).toBe(twice[0]!.number);

    // The month's commission invoice, once the month is over: the commission is gross, its tax by the rate for the organisation's country.
    let months = (
      (await call(owner, "GET", "/v1/admin/marketplace/commission-invoices")).json() as {
        invoices: CommissionInvoiceView[];
      }
    ).invoices;
    expect(months[0]).toMatchObject({ number: null, grossCents: 490 });
    expect(
      (await call(owner, "GET", `/v1/admin/marketplace/commission-invoices/${months[0]!.month}`)).json().error,
    ).toBe("commission_invoice_unavailable");
    await ctx.services
      .sql`update marketplace_entries set occurred_at = now() - interval '40 days' where order_id = ${o2!.id}`;
    months = (
      (await call(owner, "GET", "/v1/admin/marketplace/commission-invoices")).json() as {
        invoices: CommissionInvoiceView[];
      }
    ).invoices;
    const past = months.find((m) => m.grossCents === 490)!;
    const cpdf = await call(owner, "GET", `/v1/admin/marketplace/commission-invoices/${past.month}`);
    expect(cpdf.headers["content-type"]).toBe("application/pdf");
    const [ci] = await ctx.services.sql<
      { number: string; grossCents: number; taxCents: number }[]
    >`select number, gross_cents, tax_cents from marketplace_commission_invoices where tenant_id = ${owner.user.tenantId}`;
    expect(ci).toMatchObject({
      number: expect.stringMatching(/^COM-\d{4}-\d{5}$/),
      grossCents: 490,
      taxCents: Math.round((490 * 2400) / 12400),
    });
    // Issued once: the same number again.
    await call(owner, "GET", `/v1/admin/marketplace/commission-invoices/${past.month}`);
    expect(
      (await ctx.services.sql`select 1 from marketplace_commission_invoices where tenant_id = ${owner.user.tenantId}`)
        .length,
    ).toBe(1);
    await savePayouts(settings({ invoicing: "stripe" }));
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});

describe("the yearly sellers' report (ADR 0205)", () => {
  it("adds up the organisation's sales per quarter in its own copy, with hints only", async () => {
    await connectStripe();
    await savePayouts({
      providers: ["manual"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 1250, fixedCents: 50, providerFeesBy: "platform" },
      holdDays: 0,
      interval: "monthly",
      minimumCents: 0,
      release: "approval",
      refundCommission: "proportional",
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "organisation_invoices",
      issuer: { name: "Platform & Co Ltd", address: "Main street 1\n10111 UTC", vatNumber: "EE100000000" },
    });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    const tenantId = owner.user.tenantId;
    expect(
      (
        await call(owner, "PUT", "/v1/admin/marketplace/seller", {
          legalName: "Kursanbieter B OÜ",
          addressLine1: "Pikk 1",
          postalCode: "10123",
          city: "Example City",
          country: "ee",
          taxNumber: "87654321",
          iban: "EE38 2200 2210 2014 5685",
        })
      ).statusCode,
    ).toBe(200);

    // 49 € with 9 € tax: commission 5.50 €, the organisation's share 34.50 €; then half refunded.
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_rp_${order!.id}`,
        amount_total: 4900,
        total_details: { amount_tax: 900 },
        metadata: { order_id: order!.id },
      },
      PLATFORM_WH,
    );
    await hook(
      "charge.refunded",
      { id: `ch_rp_${order!.id}`, payment_intent: `pi_rp_${order!.id}`, amount_refunded: 2450, refunded: false },
      PLATFORM_WH,
    );

    // The report's year and quarter as the database counts them, in its own time zone (ADR 0518).
    const [{ year, quarter }] = (await ctx.services.sql`
      -- fixed clock: the year and quarter the report itself takes from the database
      select extract(year from now())::int as year, extract(quarter from now())::int as quarter`) as unknown as [
      { year: number; quarter: number },
    ];
    const q = quarter - 1;
    const own = (
      await call(owner, "GET", `/v1/admin/marketplace/seller-report?year=${year}`)
    ).json() as SellerReportView;
    expect(own.sellers.map((s) => s.tenantId)).toEqual([tenantId]);
    const row = own.sellers[0]!;
    expect(row).toMatchObject({
      legalName: "Kursanbieter B OÜ",
      country: "EE",
      missing: [],
      taxNumberHint: expect.stringContaining("4321"),
      currency: "eur",
    });
    expect(row).not.toHaveProperty("taxNumber");
    expect(row.quarters[q]).toEqual({
      grossCents: 2450,
      taxCents: 450,
      feesCents: 275,
      considerationCents: 1725,
      activities: 1,
    });
    expect(row.quarters.filter((_, i) => i !== q).every((x) => x.grossCents === 0 && x.activities === 0)).toBe(true);
    expect(
      ((await call(owner, "GET", `/v1/admin/marketplace/seller-report?year=${year - 1}`)).json() as SellerReportView)
        .sellers,
    ).toEqual([]);
    const ownCsv = (await call(owner, "GET", `/v1/admin/marketplace/seller-report.csv?year=${year}`)).body;
    expect(ownCsv).toContain("24.50;17.25;2.75;4.50;1");
    expect(ownCsv).not.toContain("87654321");
    expect(ownCsv).not.toContain("EE382200221020145685");
    expect((await call(buyer, "GET", `/v1/admin/marketplace/seller-report?year=${year}`)).statusCode).toBe(403);
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});
