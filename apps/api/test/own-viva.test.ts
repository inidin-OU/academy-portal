import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OwnVivaView, PaymentSettingsView } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  setMarketplace,
  signup,
  type TestContext,
} from "./helpers.js";

/** Viva on the organisation's own merchant account (ADR 0271): its credentials, Academy's payment source, its webhook, payment orders, refunds. */
const OWN = {
  merchantId: "3f1d2c4b-8a6e-4f0b-9c2d-7e5a1b3c9d01",
  apiKey: "own-api-key-123456",
  clientId: "own.client.apps.vivapayments.com",
  clientSecret: "own-secret-abcdef",
};
const IP = "198.51.100.96";
let ctx: TestContext,
  viva: Server,
  vivaUrl = "",
  n = 0;

type Obj = Record<string, any>;
const fake = {
  orders: new Map<string, Obj>(),
  transactions: new Map<string, Obj>(),
  sources: [] as { auth: string; body: Obj }[],
  created: [] as { path: string; body: Obj; auth: string }[],
};
const code = () => `75685943635${String(81600 + ++n).padStart(5, "0")}`;
const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;

function fakeViva(): Server {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (status: number, body: string) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(body);
      };
      const json = (status: number, data: unknown) => send(status, JSON.stringify(data));
      const auth = String(req.headers.authorization ?? "");
      const path = new URL(req.url!, "http://viva").pathname;
      const body = raw && req.headers["content-type"]?.includes("json") ? (JSON.parse(raw) as Obj) : {};
      if (req.method === "POST") fake.created.push({ path, body, auth });
      if (path === "/connect/token")
        return auth === basic(OWN.clientId, OWN.clientSecret)
          ? json(200, { access_token: "tok-own", expires_in: 3600 })
          : json(400, { error: "invalid_client" });
      const merchant = auth === basic(OWN.merchantId, OWN.apiKey);
      if (path === "/api/messages/config/token")
        return merchant ? json(200, { Key: "OWN-KEY" }) : json(401, { Message: "Unauthorized." });
      if (path === "/api/sources") {
        if (!merchant) return json(401, { Message: "Unauthorized." });
        if (fake.sources.some((s) => s.body.sourceCode === body.sourceCode))
          return json(409, { Message: "Source code already exists." });
        fake.sources.push({ auth, body });
        return send(200, "");
      }
      if (auth !== "Bearer tok-own") return json(401, { Message: "Unauthorized." });
      if (path === "/checkout/v2/orders") {
        const c = code();
        fake.orders.set(c, body);
        return send(200, `{"orderCode":${c}}`);
      }
      const m = path.match(/^\/checkout\/v2\/transactions\/(.+)$/);
      if (m) {
        const t = fake.transactions.get(m[1]!);
        if (!t) return json(404, ["Transaction Id does not exist."]);
        return send(
          200,
          `{"email":"buyer@example.com","amount":${t.amount},"orderCode":${t.orderCode},"statusId":"${t.statusId}","fullName":"Bea Buyer","cardCountryCode":"NL","currencyCode":"978"}`,
        );
      }
      json(404, { Message: `not in the double: ${req.method} ${path}` });
    });
  });
}

const call = (
  u: AuthResponse | null,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: IP,
    ...(u ? { headers: bearer(u.token) } : {}),
    ...(payload ? { payload } : {}),
  });
/** A webhook from the organisation's own account, as Viva sends it: unsigned. */
const webhook = (tenantId: string, eventTypeId: number, data: Obj) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/payments/viva/own/${tenantId}/webhook`,
    payload: { EventTypeId: eventTypeId, EventData: data, MessageId: randomUUID(), RetryCount: 0 },
  });
/** The buyer pays on Viva's page: a finished transaction for the order. */
const pay = (orderCode: string, cents: number, statusId = "F") => {
  const id = randomUUID();
  fake.transactions.set(id, { orderCode, amount: (cents / 100).toFixed(2), statusId });
  return id;
};
const saveMarketplace = (m: { enabled: boolean; allowOwn: boolean; allowMarketplace: boolean }) => ctx.services.sql`
  update platform_marketplace set enabled = ${m.enabled}, allow_own = ${m.allowOwn}, allow_marketplace = ${m.allowMarketplace}, updated_at = now()`;

beforeAll(async () => {
  viva = fakeViva();
  await new Promise<void>((r) => viva.listen(0, "127.0.0.1", r));
  vivaUrl = `http://127.0.0.1:${(viva.address() as AddressInfo).port}`;
  ctx = await createTestApp({ vivaApiUrl: vivaUrl, webUrl: "https://academy.example.com" });
  // No platform Viva account: the organisation's own needs none.
  await ctx.services.sql`delete from platform_viva`;
  await ctx.services.platformViva.refresh();
}, 120000);
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx?.close();
  viva?.close();
});

describe("Viva on the organisation's own account (ADR 0271)", () => {
  it("checks its credentials, opens Academy's payment source, waits for Viva's check of the webhook, sells without a fee, invoices in its name, takes refunds and Klarna, and falls back to Stripe", async () => {
    await setMarketplace(ctx, { enabled: false });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course } = await draftCourse(ctx.app, owner.token, "Own Viva course");
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    expect(
      (
        await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
          listedPublicly: true,
          priceCents: 4900,
          currency: "eur",
          access: "restricted",
        })
      ).statusCode,
    ).toBe(200);
    const buyer = await addUser(ctx.app, owner, "student");
    const tenantId = owner.user.tenantId;
    const view = async () => (await call(owner, "GET", "/v1/admin/payments/viva")).json() as OwnVivaView;
    const settings = async () => (await call(owner, "GET", "/v1/admin/payments")).json() as PaymentSettingsView;

    expect(await view()).toMatchObject({
      allowed: true,
      connected: false,
      ready: false,
      webhookUrl: `${ctx.config.cell.apiUrl}/v1/payments/viva/own/${tenantId}/webhook`,
    });

    // Credentials Viva refuses aren't stored.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN, clientSecret: "wrong-secret-123" })
      ).json().error,
    ).toBe("viva_credentials");
    expect(
      (await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN, apiKey: "wrong-api-key-123" })).json()
        .error,
    ).toBe("viva_credentials");
    expect((await view()).connected).toBe(false);

    // Checked: stored encrypted, with Academy's payment source and its return addresses for this organisation.
    const saved = (await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN })).json() as OwnVivaView;
    expect(saved).toMatchObject({
      connected: true,
      live: false,
      merchantId: OWN.merchantId,
      keyHint: "…cdef",
      sourceReady: true,
      webhookCheckedAt: null,
      ready: false,
    });
    expect(fake.sources.at(-1)).toMatchObject({
      auth: basic(OWN.merchantId, OWN.apiKey),
      body: {
        sourceCode: "academy",
        domain: new URL(ctx.config.cell.apiUrl).host,
        pathSuccess: expect.stringContaining(`/v1/payments/viva/own/${tenantId}/return`),
      },
    });
    const [row] = await ctx.services.sql<
      { apiKey: string; clientSecret: string }[]
    >`select api_key, client_secret from organisation_viva where tenant_id = ${tenantId}`;
    expect(row!.apiKey).not.toContain(OWN.apiKey);
    expect(row!.clientSecret).not.toContain(OWN.clientSecret);
    // Entered again (the source exists at Viva then): still fine.
    expect((await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN })).statusCode).toBe(200);

    // Not ready until Viva checked the webhook address in the organisation's dashboard.
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: [] });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "viva" })).json().error).toBe(
      "own_provider_unavailable",
    );
    const check = await ctx.app.inject({ method: "GET", url: `/v1/payments/viva/own/${tenantId}/webhook` });
    expect(check.json()).toEqual({ Key: "OWN-KEY" });
    expect(await view()).toMatchObject({ ready: true, webhookCheckedAt: expect.any(String) });
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: ["viva"] });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "viva" })).statusCode).toBe(200);
    expect(await settings()).toMatchObject({
      ownProvider: { current: "viva" },
      academyInvoices: true,
      invoicePayment: { available: false },
    });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toEqual({
      checkout: true,
      invoice: null,
      klarna: null,
    });

    // A purchase: a payment order on its account with its client, Academy's source, nothing withheld.
    const checkout = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    const url = checkout.json().checkoutUrl as string;
    expect(url).toMatch(new RegExp(`^${vivaUrl}/web/checkout\\?ref=\\d{16}$`));
    const created = fake.created.at(-1)!;
    expect(created).toMatchObject({
      path: "/checkout/v2/orders",
      auth: "Bearer tok-own",
      body: { amount: 4900, currencyCode: "978", sourceCode: "academy" },
    });
    expect(created.body.isvAmount).toBeUndefined();
    expect(created.body.klarnaOrderOptions).toBeUndefined();
    const [order] = await ctx.services.sql<
      {
        id: string;
        orderCode: string;
        stripeAccount: string;
        saleModel: string | null;
        merchantId: string;
        commissionCents: number | null;
      }[]
    >`
      select id, viva_order_code as order_code, stripe_account, sale_model, viva_merchant_id as merchant_id, commission_cents from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({
      stripeAccount: "organisation",
      saleModel: null,
      merchantId: OWN.merchantId,
      commissionCents: null,
    });
    expect(url).toContain(order!.orderCode);

    // A webhook naming another merchant, or a transaction Viva doesn't know, books nothing.
    const paidId = pay(order!.orderCode, 4900);
    expect((await webhook(tenantId, 1796, { TransactionId: paidId, MerchantId: randomUUID() })).statusCode).toBe(200);
    expect(
      (await webhook(tenantId, 1796, { TransactionId: randomUUID(), MerchantId: OWN.merchantId })).statusCode,
    ).toBe(200);
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("pending");

    // Back from Viva's page: read back with its client, paid, Academy's invoice in its name, nothing in any marketplace balance.
    const back = await ctx.app.inject({
      method: "GET",
      url: `/v1/payments/viva/own/${tenantId}/return?t=${paidId}&s=${order!.orderCode}`,
    });
    expect(back.statusCode).toBe(303);
    expect(back.headers.location).toContain(`checkout=success&order=${order!.id}`);
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });
    // The webhook for it changes nothing more.
    expect((await webhook(tenantId, 1796, { TransactionId: paidId, MerchantId: OWN.merchantId })).statusCode).toBe(200);
    const invoices = await ctx.services.sql<
      { seller: string; grossCents: number }[]
    >`select seller, gross_cents from marketplace_invoices where order_id = ${order!.id}`;
    expect(invoices).toEqual([{ seller: "organisation", grossCents: 4900 }]);
    expect(await ctx.services.sql`select 1 from marketplace_entries where order_id = ${order!.id}`).toHaveLength(0);
    // Not a marketplace order: the platform's return address doesn't know it.
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/payments/viva/return?t=${paidId}&s=${order!.orderCode}` }))
        .headers.location,
    ).toBe("https://academy.example.com");

    // Refunded at Viva, in part and then the rest: only the full refund takes the course away.
    const part = randomUUID();
    fake.transactions.set(part, { orderCode: order!.orderCode, amount: "19.00", statusId: "F" });
    expect(
      (await webhook(tenantId, 1797, { TransactionId: part, ParentId: paidId, MerchantId: OWN.merchantId })).statusCode,
    ).toBe(200);
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });
    const rest = randomUUID();
    fake.transactions.set(rest, { orderCode: order!.orderCode, amount: "30.00", statusId: "F" });
    expect(
      (await webhook(tenantId, 1797, { TransactionId: rest, ParentId: paidId, MerchantId: OWN.merchantId })).statusCode,
    ).toBe(200);
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("refunded");
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: false });

    // Klarna: once the organisation says it is on at Viva, on Viva's page with the order's lines, no address asked.
    const payer = {
      givenName: "Kim",
      familyName: "Koper",
      line1: "Keizersgracht 9",
      postalCode: "1015 CJ",
      city: "Amsterdam",
      country: "NL",
    };
    expect(
      ((await call(owner, "PUT", "/v1/admin/payments/viva/options", { klarna: true })).json() as OwnVivaView).klarna,
    ).toBe(true);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: false });
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).json().error,
    ).toBe("klarna_unavailable");
    const second = await addUser(ctx.app, owner, "student");
    expect(
      (await call(second, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true }))
        .statusCode,
    ).toBe(200);
    expect(fake.created.at(-1)!.body.klarnaOrderOptions).toMatchObject({
      orderLines: [{ totalAmount: 4900, quantity: 1 }],
    });

    // Course bundles and subscriptions don't run on Viva.
    const made = await call(owner, "POST", "/v1/admin/course-offers", {
      title: "Viva bundle",
      summary: "",
      courseIds: [course.id],
      amountCents: 9900,
      currency: "eur",
      interval: "once",
    });
    expect(made.statusCode, made.body).toBe(201);
    expect(
      (
        await call(owner, "PUT", `/v1/admin/course-offers/${made.json().offer.id}/status`, { status: "published" })
      ).json().error,
    ).toBe("own_stripe_required");

    // Viva takes euros only here.
    expect((await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, { currency: "usd" })).statusCode).toBe(200);
    expect(
      (
        await call(second, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("viva_currency");

    // Credentials of another merchant that Viva refuses leave the stored account as it is.
    expect(
      (await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN, merchantId: randomUUID() })).json()
        .error,
    ).toBe("viva_credentials");
    expect(await view()).toMatchObject({ merchantId: OWN.merchantId, ready: true });

    // Forgotten: back to Stripe, which isn't connected; a late webhook finds nothing to read with.
    expect((await call(owner, "DELETE", "/v1/admin/payments/viva")).statusCode).toBe(200);
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: [] });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toMatchObject({ checkout: false, klarna: null });
    expect((await webhook(tenantId, 1796, { TransactionId: paidId })).json()).toEqual({ received: true });
    expect((await ctx.app.inject({ method: "GET", url: `/v1/payments/viva/own/${tenantId}/webhook` })).statusCode).toBe(
      404,
    );
  });

  it("isn't offered where the platform lets no organisation sell with its own account", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true });
    const owner = await signup(ctx.app);
    expect((await call(owner, "GET", "/v1/admin/payments/viva")).json()).toMatchObject({
      allowed: false,
      connected: false,
    });
    expect((await call(owner, "PUT", "/v1/admin/payments/viva", { live: false, ...OWN })).json().error).toBe(
      "own_not_allowed",
    );
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});
