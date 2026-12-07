import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationTaxRate, PaymentOptions, PaymentSettingsView } from "@academy/contracts";
import { invoiceSale } from "../src/payments/marketplace-invoices.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * Organisations' own payment providers, the base (ADR 0259): the provider on the own account,
 * what runs only on Stripe, the organisation's own tax rates and Academy's invoices in its name.
 */

let ctx: TestContext;
const sessions: URLSearchParams[] = [];
const stripe: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const json = (status: number, v: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.method === "GET" && req.url === "/v1/account")
      return json(200, { id: "acct_own", settings: { dashboard: { display_name: "Own Stripe" } } });
    if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
      sessions.push(new URLSearchParams(body));
      return json(200, {
        id: `cs_own_${sessions.length}`,
        url: `https://checkout.stripe.test/pay/cs_own_${sessions.length}`,
      });
    }
    json(404, { error: { message: "not in the double" } });
  });
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** An organisation with a paid course and a member to buy it. */
async function shop() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Own course");
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  expect(
    (
      await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
        listedPublicly: true,
        priceCents: 11900,
        currency: "eur",
        access: "restricted",
      })
    ).statusCode,
  ).toBe(200);
  const buyer = await addUser(ctx.app, owner, "student");
  return { owner, course, buyer };
}

beforeAll(async () => {
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    stripeApiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
}, 120000);
afterAll(async () => {
  await ctx.close();
  stripe.close();
});

describe("the provider on the organisation's own account (ADR 0259)", () => {
  it("offers only providers whose account is connected, and keeps what runs on Stripe to Stripe", async () => {
    const { owner, course, buyer } = await shop();
    const view = async () => (await call(owner, "GET", "/v1/admin/payments")).json() as PaymentSettingsView;
    expect((await view()).ownProvider).toEqual({ current: "stripe", choices: [] });
    // Nothing connected: no provider can be chosen, Stripe neither.
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "stripe" })).json().error).toBe(
      "own_provider_unavailable",
    );
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "mangopay" })).statusCode).toBe(
      400,
    );

    // Its own Stripe connected: Stripe is the one to choose; Mollie has no integration yet.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments", {
          secretKey: "sk_test_ownprovider1234",
          webhookSecret: "whsec_ownprovider1234",
        })
      ).statusCode,
    ).toBe(200);
    expect(await view()).toMatchObject({
      ownProvider: { current: "stripe", choices: ["stripe"] },
      academyInvoices: false,
      invoicePayment: { available: true },
    });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "stripe" })).json()).toEqual({
      ownProvider: { current: "stripe", choices: ["stripe"] },
    });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "mollie" })).json().error).toBe(
      "own_provider_unavailable",
    );
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().checkoutUrl,
    ).toMatch(/^https:\/\/checkout\.stripe\.test\//);

    // Selling with another provider (as its step will let it): nothing goes to Stripe any more, payment on invoice neither.
    await ctx.services.sql`update payment_settings set invoice_payment = true where tenant_id = ${owner.user.tenantId}`;
    await ctx.services
      .sql`update organisation_payments set own_provider = 'mollie' where tenant_id = ${owner.user.tenantId}`;
    const before = sessions.length;
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    expect(sessions.length).toBe(before);
    expect((await call(buyer, "GET", "/v1/payments/options")).json() as PaymentOptions).toMatchObject({
      checkout: false,
      invoice: null,
    });
    expect(await view()).toMatchObject({
      ownProvider: { current: "mollie", choices: ["stripe"] },
      academyInvoices: true,
      invoicePayment: { available: false },
    });
    const audit = await ctx.services
      .sql`select 1 from audit_log where tenant_id = ${owner.user.tenantId} and action = 'payments.own_provider_changed'`;
    expect(audit.length).toBe(1);

    // Back to Stripe: it sells with Stripe again at once.
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "stripe" })).statusCode).toBe(200);
    expect((await call(buyer, "GET", "/v1/payments/options")).json() as PaymentOptions).toMatchObject({
      checkout: true,
      invoice: { dueDays: 14 },
    });
  });
});

describe("the organisation's own tax rates (ADR 0259)", () => {
  it("keeps them per organisation, for its admins, and Academy's invoices in its name take them before the platform's", async () => {
    const { owner, course, buyer } = await shop();
    const other = await signup(ctx.app);
    expect((await call(owner, "GET", "/v1/admin/tax-rates")).json()).toEqual({ rates: [] });
    expect(
      (
        await call(owner, "PUT", "/v1/admin/tax-rates", {
          rates: [{ country: "DE", kind: "commission", rateBps: 1900 }],
        })
      ).statusCode,
    ).toBe(400);
    expect((await call(buyer, "PUT", "/v1/admin/tax-rates", { rates: [] })).statusCode).toBe(403);

    // An order on its own account with another provider than Stripe, paid; the platform keeps 7 % for courses in Malta (a country no other test uses).
    await ctx.services
      .sql`insert into marketplace_tax_rates (country, kind, rate_bps) values ('MT', 'course', 700) on conflict (country, kind) do update set rate_bps = excluded.rate_bps`;
    const order = async () => {
      const [o] = await ctx.services.sql<{ id: string }[]>`
        insert into orders (tenant_id, course_id, user_id, amount_cents, currency, customer_email, status, paid_at, stripe_account, payment_provider)
        values (${owner.user.tenantId}, ${course.id}, ${buyer.user.id}, 11900, 'eur', ${buyer.user.email}, 'paid', now(), 'organisation', 'mollie') returning id`;
      return o!.id;
    };
    const buyerMt = {
      name: "Erika Muster",
      email: buyer.user.email,
      address: "Triq il-Kbira 1\nValletta",
      country: "MT",
      vatId: null,
    };
    const first = await order();
    // No rates of its own: the platform's.
    expect(await invoiceSale(ctx.services.sql, first, buyerMt)).toEqual({ taxCents: 779 });

    const saved = await call(owner, "PUT", "/v1/admin/tax-rates", {
      rates: [
        { country: "*", kind: "*", rateBps: 0, note: "Outside the EU" },
        { country: "mt", kind: "course", rateBps: 1900 },
        { country: "MT", kind: "*", rateBps: 700 },
      ],
    });
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as { rates: OrganisationTaxRate[] }).rates).toEqual([
      { country: "MT", kind: "course", rateBps: 1900, note: null },
      { country: "MT", kind: "*", rateBps: 700, note: null },
      { country: "*", kind: "*", rateBps: 0, note: "Outside the EU" },
    ]);
    // Another organisation sees none of them.
    expect((await call(other, "GET", "/v1/admin/tax-rates")).json()).toEqual({ rates: [] });

    // Its own rates now: 19 % for a course in Malta, in its own series.
    const second = await order();
    expect(await invoiceSale(ctx.services.sql, second, buyerMt)).toEqual({ taxCents: 1900 });
    expect(await invoiceSale(ctx.services.sql, second, buyerMt)).toEqual({ taxCents: 1900 });
    const invoices = await ctx.services.sql<{ orderId: string; seller: string; number: string; rateBps: number }[]>`
      select order_id, seller, number, rate_bps from marketplace_invoices where tenant_id = ${owner.user.tenantId} order by issued_at`;
    expect(invoices.map((i) => [i.orderId, i.seller, i.rateBps])).toEqual([
      [first, "organisation", 700],
      [second, "organisation", 1900],
    ]);
    expect(invoices[1]!.number).toMatch(new RegExp(`^INV-${owner.slug.toUpperCase().slice(0, 12)}-\\d{4}-00002$`));

    // An order on its own Stripe gets Stripe's invoice, not Academy's.
    const [viaStripe] = await ctx.services.sql<{ id: string }[]>`
      insert into orders (tenant_id, course_id, user_id, amount_cents, currency, status, stripe_account)
      values (${owner.user.tenantId}, ${course.id}, ${buyer.user.id}, 11900, 'eur', 'paid', 'organisation') returning id`;
    expect(await invoiceSale(ctx.services.sql, viaStripe!.id, buyerMt)).toBeNull();
    await ctx.services.sql`delete from marketplace_tax_rates where country = 'MT' and kind = 'course'`;
  });
});
