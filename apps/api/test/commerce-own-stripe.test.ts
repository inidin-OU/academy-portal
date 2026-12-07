// An organisation's own Stripe account and payment on invoice. One part of the commerce tests (see commerce.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  setMarketplace,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { signWebhook } from "../src/payments/stripe.js";

// ── A fake Stripe: records Checkout Session requests ──
const sessions: { form: URLSearchParams; auth: string; idempotency: string }[] = [];
let stripeDown = false;
/** Checkout Sessions read back for their invoice and receipt. */
// oxlint-disable-next-line eslint/no-unused-vars -- the fake Stripe counts them; only commerce.test.ts reads the count.
let lookups = 0;
/** Coupons made for vouchers. */
const coupons: URLSearchParams[] = [];
/** Calls for invoices to pay by transfer: customers, invoices, their lines, finalising and sending. */
const invoiceCalls: { path: string; form: URLSearchParams }[] = [];
const fakeStripe: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const json = (status: number, v: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (stripeDown) return json(500, { error: { message: "boom" } });
    if (req.method === "GET" && req.url === "/v1/account") {
      if (String(req.headers.authorization).includes("bad"))
        return json(401, { error: { message: "Invalid API Key provided" } });
      return json(200, { id: "acct_org1", settings: { dashboard: { display_name: "Sunrise Stripe" } } });
    }
    if (req.method === "GET" && req.url?.startsWith("/v1/checkout/sessions/")) {
      lookups++;
      const id = req.url.split("/").pop()!.split("?")[0];
      return json(200, {
        id,
        amount_subtotal: 12900,
        total_details: { amount_discount: 0, amount_tax: 2059 },
        invoice: { id: "in_123", number: "INV-0001", hosted_invoice_url: "https://invoice.stripe.test/i/in_123" },
        payment_intent: { id: "pi_123", latest_charge: { receipt_url: "https://pay.stripe.test/receipts/ch_1" } },
      });
    }
    if (req.method === "POST" && /^\/v1\/(customers|invoices|invoiceitems)/.test(req.url ?? "")) {
      invoiceCalls.push({ path: req.url!, form: new URLSearchParams(body) });
      const n = invoiceCalls.length;
      if (req.url === "/v1/customers") return json(200, { id: `cus_${n}` });
      if (req.url === "/v1/invoiceitems") return json(200, { id: `ii_${n}` });
      if (req.url === "/v1/invoices") return json(200, { id: `in_inv_${n}`, status: "draft" });
      const id = req.url!.split("/")[3];
      return json(200, {
        id,
        status: "open",
        number: `INV-T-${n}`,
        hosted_invoice_url: `https://invoice.stripe.test/i/${id}`,
      });
    }
    if (req.method === "POST" && req.url === "/v1/coupons") {
      const n = coupons.push(new URLSearchParams(body));
      return json(200, { id: `co_test_${n}` });
    }
    if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
      const n = sessions.push({
        form: new URLSearchParams(body),
        auth: String(req.headers.authorization),
        idempotency: String(req.headers["idempotency-key"]),
      });
      // Checkout session ids are unique in the database, which the commerce test files share on a worker:
      // each part's fake numbers its own.
      return json(200, { id: `cs_own_account_${n}`, url: `https://checkout.stripe.test/pay/cs_own_account_${n}` });
    }
    json(404, { error: { message: "not found" } });
  });
});

const WHSEC = "whsec_test_secret";
let ctx: TestContext;
let catalogSlug: string;

beforeAll(async () => {
  await new Promise<void>((r) => fakeStripe.listen(0, "127.0.0.1", r));
  const port = (fakeStripe.address() as AddressInfo).port;
  catalogSlug = uniqueSlug("shop");
  ctx = await createTestApp({
    publicCatalogOrg: catalogSlug,
    webUrl: "https://academy.example.com",
    stripe: {
      secretKey: "sk_test_123",
      webhookSecret: WHSEC,
      apiUrl: `http://127.0.0.1:${port}`,
      automaticTax: false,
      invoices: true,
    },
  });
  // Organisations here sell through the platform's account (the double): a marketplace only (ADR 0200).
  await setMarketplace(ctx, { enabled: true, allowOwn: false, allowMarketplace: true });
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
  fakeStripe.close();
});

/** Without the marketplace: each organisation sells with its own account only. */
function ownAccountsOnly() {
  beforeAll(() => setMarketplace(ctx, { enabled: false }));
  afterAll(() => setMarketplace(ctx, { enabled: true, allowOwn: false, allowMarketplace: true }));
}

describe("organisation's own Stripe account", () => {
  ownAccountsOnly();
  it("is connected in Admin → Sales and takes the payments for that organisation only", async () => {
    const port = (fakeStripe.address() as AddressInfo).port;
    const app = await createTestApp({
      stripeApiUrl: `http://127.0.0.1:${port}`,
      webUrl: "https://academy.example.com",
    });
    const req = (method: "GET" | "PUT" | "DELETE" | "POST" | "PATCH", url: string, token?: string, payload?: object) =>
      app.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
    const hook = (tenantId: string, type: string, object: object, secret: string) => {
      const payload = JSON.stringify({ id: "evt_x", type, data: { object } });
      return app.app.inject({
        method: "POST",
        url: `/v1/payments/stripe/webhook/${tenantId}`,
        headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, secret) },
        payload,
      });
    };
    try {
      const owner = await signup(app.app);
      await publishOrganisation(app.app, owner);
      const teacher = await addUser(app.app, owner, "trainer");
      const before = (await req("GET", "/v1/admin/payments", owner.token)).json();
      expect(before).toMatchObject({
        source: null,
        account: null,
        webhookUrl: expect.stringMatching(new RegExp(`/v1/payments/stripe/webhook/${owner.user.tenantId}$`)),
      });
      expect(before.webhookEvents).toContain("checkout.session.completed");
      expect((await req("GET", "/v1/admin/payments", teacher.token)).statusCode).toBe(403);

      // Wrong key formats and keys Stripe refuses are not saved.
      expect(
        (
          await req("PUT", "/v1/admin/payments", owner.token, {
            secretKey: "nope",
            webhookSecret: "whsec_abcdefghijkl",
          })
        ).statusCode,
      ).toBe(400);
      const refused = await req("PUT", "/v1/admin/payments", owner.token, {
        secretKey: "sk_test_badbadbadbad",
        webhookSecret: "whsec_abcdefghijkl",
      });
      expect(refused.json().error).toBe("stripe_key_invalid");

      const WH = "whsec_orgsecret12345";
      const ok = await req("PUT", "/v1/admin/payments", owner.token, {
        secretKey: "sk_test_org1234567890",
        webhookSecret: WH,
        invoices: true,
      });
      expect(ok.json()).toMatchObject({ ok: true, account: { id: "acct_org1", name: "Sunrise Stripe" } });
      const after = (await req("GET", "/v1/admin/payments", owner.token)).json();
      expect(after).toMatchObject({
        source: "organisation",
        invoices: true,
        account: { name: "Sunrise Stripe", livemode: false, keyHint: "sk_test_…7890" },
      });
      expect(JSON.stringify(after)).not.toContain("sk_test_org1234567890");
      expect(JSON.stringify(after)).not.toContain(WH);
      // Stored encrypted.
      const [row] = await app.services
        .sql`select secret_key, webhook_secret from payment_settings where tenant_id = ${owner.user.tenantId}`;
      expect(String(row!.secret_key)).not.toContain("sk_test");
      expect(String(row!.webhook_secret)).not.toContain("whsec");

      // A paid course open to the whole organisation still has to be bought, also by members.
      const { course } = await draftCourse(app.app, owner.token, "Org-wide paid");
      await req("POST", `/v1/courses/${course.id}/publish`, owner.token);
      await req("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { listedPublicly: true, priceCents: 2500 });
      const member = await addUser(app.app, owner, "student");
      expect((await req("GET", "/v1/courses", member.token)).json().courses).toEqual([]);
      expect((await req("GET", `/v1/courses/${course.id}/access`, member.token)).json()).toMatchObject({
        access: false,
      });
      expect((await req("GET", `/v1/public/orgs/${owner.slug}`, owner.token)).json().payments).toBe(true);

      const checkout = await req("POST", `/v1/courses/${course.id}/checkout`, member.token, {
        waiver: true,
        waiverAcknowledged: true,
      });
      expect(checkout.statusCode).toBe(200);
      expect(sessions.at(-1)!.auth).toBe("Bearer sk_test_org1234567890");
      expect(sessions.at(-1)!.form.get("invoice_creation[enabled]")).toBe("true");
      const sessionId = (checkout.json().checkoutUrl as string).split("/").pop()!;

      // Another organisation's webhook secret can't touch this order.
      const other = await signup(app.app);
      await req("PUT", "/v1/admin/payments", other.token, {
        secretKey: "sk_test_other123456789",
        webhookSecret: "whsec_othersecret123",
      });
      const forged = await hook(
        other.user.tenantId,
        "checkout.session.completed",
        { id: sessionId, payment_status: "paid" },
        "whsec_othersecret123",
      );
      expect(forged.json().outcome).toBe("unknown order");
      expect(
        (
          await hook(
            owner.user.tenantId,
            "checkout.session.completed",
            { id: sessionId, payment_status: "paid" },
            "whsec_othersecret123",
          )
        ).statusCode,
      ).toBe(400);
      expect((await req("GET", `/v1/courses/${course.id}/access`, member.token)).json().access).toBe(false);

      // The organisation's own webhook completes the purchase.
      expect(
        (
          await hook(
            owner.user.tenantId,
            "checkout.session.completed",
            { id: sessionId, payment_status: "paid", payment_intent: "pi_org" },
            WH,
          )
        ).json().outcome,
      ).toBe("paid");
      expect((await req("GET", `/v1/courses/${course.id}/access`, member.token)).json()).toMatchObject({
        access: true,
        order: { status: "paid" },
      });

      // No VAT charged: no Stripe Tax, and the invoice says why in the organisation's own words (ADR 0205).
      expect(
        (
          await req("PUT", "/v1/admin/payments", owner.token, {
            automaticTax: true,
            smallBusiness: true,
            invoiceNote: "Kein Umsatzsteuerausweis (Kleinunternehmen).",
          })
        ).statusCode,
      ).toBe(200);
      expect((await req("GET", "/v1/admin/payments", owner.token)).json()).toMatchObject({
        automaticTax: false,
        smallBusiness: true,
      });
      const { course: small } = await (async () => {
        const { course } = await draftCourse(app.app, owner.token, "Small business course");
        await req("POST", `/v1/courses/${course.id}/publish`, owner.token);
        await req("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
          listedPublicly: true,
          priceCents: 3000,
          access: "restricted",
        });
        return { course };
      })();
      await req("POST", `/v1/courses/${small.id}/checkout`, member.token, { waiver: true, waiverAcknowledged: true });
      expect(sessions.at(-1)!.form.get("invoice_creation[invoice_data][footer]")).toBe(
        "Kein Umsatzsteuerausweis (Kleinunternehmen).",
      );
      expect(sessions.at(-1)!.form.get("automatic_tax[enabled]")).toBeNull();

      // Options alone keep the keys; disconnecting turns payments off.
      expect((await req("PUT", "/v1/admin/payments", owner.token, { automaticTax: true })).statusCode).toBe(200);
      // Invoices are always on for paid offers (ADR 0023), whatever the stored option says.
      expect((await req("GET", "/v1/admin/payments", owner.token)).json()).toMatchObject({
        source: "organisation",
        automaticTax: true,
        invoices: true,
      });
      expect((await req("DELETE", "/v1/admin/payments", owner.token)).statusCode).toBe(200);
      expect((await req("GET", `/v1/public/orgs/${owner.slug}`, owner.token)).json().payments).toBe(false);
      expect(
        (await hook(owner.user.tenantId, "charge.refunded", { payment_intent: "pi_org", refunded: true }, WH))
          .statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });
});

describe("payment on invoice", () => {
  ownAccountsOnly();
  it("books now and pays by transfer: access on payment or on booking, cancelled invoices take it back", async () => {
    const port = (fakeStripe.address() as AddressInfo).port;
    const app = await createTestApp({
      stripeApiUrl: `http://127.0.0.1:${port}`,
      webUrl: "https://academy.example.com",
    });
    const req = (method: "GET" | "PUT" | "POST" | "PATCH", url: string, token?: string, payload?: object) =>
      app.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
    const WH = "whsec_invoicesecret123";
    const hook = (tenantId: string, type: string, object: object) => {
      const payload = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
      return app.app.inject({
        method: "POST",
        url: `/v1/payments/stripe/webhook/${tenantId}`,
        headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, WH) },
        payload,
      });
    };
    const billing = {
      name: "Acme GmbH",
      line1: "Hauptstr. 1",
      postalCode: "10115",
      city: "Berlin",
      country: "de",
      vatId: "DE123456789",
    };
    try {
      const owner = await signup(app.app);
      await publishOrganisation(app.app, owner);
      const { course } = await (async () => {
        const { course } = await draftCourse(app.app, owner.token, "Invoice course");
        await req("POST", `/v1/courses/${course.id}/publish`, owner.token);
        await req("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
          listedPublicly: true,
          priceCents: 50000,
          currency: "eur",
          access: "restricted",
        });
        return { course };
      })();
      const buyer = await addUser(app.app, owner, "student");

      // Not offered until the organisation connects its own Stripe and switches it on.
      expect(
        (
          await req("POST", `/v1/courses/${course.id}/invoice`, buyer.token, {
            waiver: true,
            waiverAcknowledged: true,
            billing,
          })
        ).json().error,
      ).toBe("invoice_unavailable");
      expect((await req("PUT", "/v1/admin/payments/invoice", owner.token, { enabled: true })).json().error).toBe(
        "own_stripe_required",
      );
      await req("PUT", "/v1/admin/payments", owner.token, { secretKey: "sk_test_inv1234567890", webhookSecret: WH });
      expect(
        (await req("PUT", "/v1/admin/payments/invoice", owner.token, { enabled: true, dueDays: 30, access: "payment" }))
          .statusCode,
      ).toBe(200);
      expect((await req("GET", "/v1/admin/payments", owner.token)).json().invoicePayment).toEqual({
        available: true,
        enabled: true,
        dueDays: 30,
        access: "payment",
      });
      expect((await req("GET", "/v1/payments/options", buyer.token)).json()).toEqual({
        checkout: true,
        invoice: { dueDays: 30, access: "payment", vat: { mode: "included", reason: null } },
        klarna: null,
      });
      expect((await req("GET", "/v1/admin/payments", owner.token)).json().webhookEvents).toContain("invoice.paid");

      // Access on payment: the invoice goes out, the course opens once it is paid.
      const before = invoiceCalls.length;
      const booked = (
        await req("POST", `/v1/courses/${course.id}/invoice`, buyer.token, {
          waiver: true,
          waiverAcknowledged: true,
          billing,
        })
      ).json();
      expect(booked).toMatchObject({
        access: false,
        invoiceUrl: expect.stringContaining("https://invoice.stripe.test/i/"),
        dueAt: expect.any(String),
      });
      const calls = invoiceCalls.slice(before);
      expect(calls.map((c) => c.path.replace(/in_inv_\d+/, "ID"))).toEqual([
        "/v1/customers",
        "/v1/invoices",
        "/v1/invoiceitems",
        "/v1/invoices/ID/finalize",
        "/v1/invoices/ID/send",
      ]);
      expect(Object.fromEntries(calls[0]!.form)).toMatchObject({
        name: "Acme GmbH",
        email: buyer.user.email,
        "address[country]": "DE",
        "tax_id_data[0][value]": "DE123456789",
      });
      expect(Object.fromEntries(calls[1]!.form)).toMatchObject({
        collection_method: "send_invoice",
        days_until_due: "30",
      });
      expect(Object.fromEntries(calls[2]!.form)).toMatchObject({
        amount: "50000",
        currency: "eur",
        description: "Invoice course",
      });
      const invoiceId = `in_inv_${before + 2}`;
      expect((await req("GET", `/v1/courses/${course.id}/access`, buyer.token)).json()).toMatchObject({
        access: false,
        order: { status: "pending" },
      });
      const pending = (await req("GET", "/v1/me/purchases", buyer.token)).json().purchases[0];
      expect(pending).toMatchObject({ status: "pending", dueAt: expect.any(String), document: true });
      expect((await req("GET", `/v1/me/purchases/${pending.id}/document`, buyer.token)).json()).toEqual({
        kind: "invoice",
        url: `https://invoice.stripe.test/i/${invoiceId}`,
      });
      expect(
        (await hook(owner.user.tenantId, "invoice.paid", { id: invoiceId, amount_paid: 50000, tax: 7983 })).json()
          .outcome,
      ).toBe("paid");
      expect((await req("GET", `/v1/courses/${course.id}/access`, buyer.token)).json()).toMatchObject({
        access: true,
        order: { status: "paid" },
      });

      // Access on booking: another buyer gets the course at once; a voided invoice takes it back.
      await req("PUT", "/v1/admin/payments/invoice", owner.token, { enabled: true, dueDays: 14, access: "booking" });
      const second = await addUser(app.app, owner, "student");
      const before2 = invoiceCalls.length;
      const now = (
        await req("POST", `/v1/courses/${course.id}/invoice`, second.token, {
          waiver: true,
          waiverAcknowledged: true,
          billing: { ...billing, email: "ap@acme.example" },
        })
      ).json();
      expect(now.access).toBe(true);
      expect((await req("GET", `/v1/courses/${course.id}/access`, second.token)).json().access).toBe(true);
      const secondInvoice = `in_inv_${before2 + 2}`;
      expect((await hook(owner.user.tenantId, "invoice.voided", { id: secondInvoice })).json().outcome).toBe(
        "cancelled",
      );
      expect((await req("GET", `/v1/courses/${course.id}/access`, second.token)).json().access).toBe(false);
      // Invoices of Checkout payments aren't touched here.
      expect((await hook(owner.user.tenantId, "invoice.paid", { id: "in_from_checkout" })).json().outcome).toBe(
        "ignored",
      );
    } finally {
      await app.close();
    }
  });
});
