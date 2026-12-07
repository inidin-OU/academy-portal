import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OwnAdyenView, PaymentSettingsView } from "@academy/contracts";
import { itemSignature } from "../src/payments/adyen.js";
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

/** Adyen on the organisation's own merchant account (ADR 0273): its key checked, payment links without splits, webhooks signed with its HMAC key. */
const OWN = { merchantAccount: "SchoolOwnECOM", apiKey: "AQE-own-checkout-key-1234567890abcdef" };
const HMAC = "A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90";
const IP = "198.51.100.97";
let ctx: TestContext,
  adyen: Server,
  n = 0;

type Obj = Record<string, any>;
const fake = {
  links: [] as Obj[],
  created: [] as { path: string; body: Obj; key: string; idempotency: string | undefined }[],
};

function fakeAdyen(): Server {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      const key = String(req.headers["x-api-key"] ?? "");
      const path = req.url!.split("?")[0]!;
      const body = raw ? (JSON.parse(raw) as Obj) : {};
      if (key !== OWN.apiKey)
        return json(401, {
          status: 401,
          errorCode: "000",
          message: "HTTP Status Response - Unauthorized",
          errorType: "security",
        });
      if (req.method === "POST")
        fake.created.push({ path, body, key, idempotency: req.headers["idempotency-key"] as string | undefined });
      if (body.merchantAccount && body.merchantAccount !== OWN.merchantAccount)
        return json(403, { status: 403, errorCode: "901", message: "Invalid Merchant Account", errorType: "security" });
      if (path === "/checkout/v71/paymentMethods") return json(200, { paymentMethods: [{ type: "scheme" }] });
      if (path === "/checkout/v71/paymentLinks") {
        const link = { id: `PLOWN${++n}`, url: `https://test.adyen.link/PLOWN${n}`, status: "active", ...body };
        fake.links.push(link);
        return json(201, link);
      }
      json(404, { status: 404, message: `not in the double: ${req.method} ${path}` });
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
/** A standard webhook from the organisation's own account with one item, signed with its HMAC key (or another). */
function webhook(tenantId: string, item: Obj, key = HMAC) {
  const full = {
    merchantAccountCode: OWN.merchantAccount,
    originalReference: "",
    success: "true",
    ...item,
    additionalData: { ...item.additionalData },
  };
  full.additionalData.hmacSignature = itemSignature(full, key);
  return ctx.app.inject({
    method: "POST",
    url: `/v1/payments/adyen/own/${tenantId}/webhook`,
    payload: { live: "false", notificationItems: [{ NotificationRequestItem: full }] },
  });
}
const saveMarketplace = (m: { enabled: boolean; allowOwn: boolean; allowMarketplace: boolean }) => ctx.services.sql`
  update platform_marketplace set enabled = ${m.enabled}, allow_own = ${m.allowOwn}, allow_marketplace = ${m.allowMarketplace}, updated_at = now()`;
const statusOf = async (orderId: string) =>
  (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${orderId}`)[0]!.status;

beforeAll(async () => {
  adyen = fakeAdyen();
  await new Promise<void>((r) => adyen.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    adyenApiUrl: `http://127.0.0.1:${(adyen.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  // No platform Adyen account: the organisation's own needs none.
  await ctx.services.sql`delete from platform_adyen`;
  await ctx.services.platformAdyen.refresh();
}, 120000);
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx?.close();
  adyen?.close();
});

describe("Adyen on the organisation's own account (ADR 0273)", () => {
  it("checks its key, waits for a signed webhook, sells with payment links without splits, invoices in its name, takes refunds and Klarna, and falls back to Stripe", async () => {
    await setMarketplace(ctx, { enabled: false });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course } = await draftCourse(ctx.app, owner.token, "Own Adyen course");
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
    const view = async () => (await call(owner, "GET", "/v1/admin/payments/adyen")).json() as OwnAdyenView;
    const settings = async () => (await call(owner, "GET", "/v1/admin/payments")).json() as PaymentSettingsView;
    const credentials = { live: false, merchantAccount: OWN.merchantAccount, apiKey: OWN.apiKey, hmacKey: HMAC };

    // The webhook address is shown before anything is stored: the HMAC key comes from creating it.
    expect(await view()).toMatchObject({
      allowed: true,
      connected: false,
      ready: false,
      webhookUrl: `${ctx.config.cell.apiUrl}/v1/payments/adyen/own/${tenantId}/webhook`,
    });
    expect(
      (
        await webhook(tenantId, {
          eventCode: "AUTHORISATION",
          pspReference: "test_AUTHORISATION_1",
          merchantReference: "testMerchantRef1",
        })
      ).statusCode,
    ).toBe(404);

    // What Adyen refuses isn't stored; a live account needs its URL prefix.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments/adyen", {
          ...credentials,
          apiKey: "AQE-wrong-key-1234567890abcdef",
        })
      ).json().error,
    ).toBe("adyen_credentials");
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments/adyen", { ...credentials, merchantAccount: "SomeoneElseECOM" })
      ).json().error,
    ).toBe("adyen_credentials");
    expect((await call(owner, "PUT", "/v1/admin/payments/adyen", { ...credentials, live: true })).statusCode).toBe(400);
    expect((await view()).connected).toBe(false);

    // Checked: stored encrypted, not ready until a webhook signed with its key arrives.
    expect((await call(owner, "PUT", "/v1/admin/payments/adyen", credentials)).json()).toMatchObject({
      connected: true,
      live: false,
      merchantAccount: OWN.merchantAccount,
      keyHint: "…cdef",
      webhookCheckedAt: null,
      ready: false,
    });
    const [row] = await ctx.services.sql<
      { apiKey: string; hmacKey: string }[]
    >`select api_key, hmac_key from organisation_adyen where tenant_id = ${tenantId}`;
    expect(row!.apiKey).not.toContain(OWN.apiKey);
    expect(row!.hmacKey).not.toContain(HMAC);
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "adyen" })).json().error).toBe(
      "own_provider_unavailable",
    );
    // Signed with another key: refused, and still not ready.
    expect(
      (
        await webhook(
          tenantId,
          { eventCode: "AUTHORISATION", pspReference: "test_AUTHORISATION_1", merchantReference: "testMerchantRef1" },
          "00".repeat(32),
        )
      ).statusCode,
    ).toBe(401);
    expect((await view()).ready).toBe(false);
    // Adyen's test notification, signed with its key: ready.
    const test = await webhook(tenantId, {
      eventCode: "AUTHORISATION",
      pspReference: "test_AUTHORISATION_1",
      merchantReference: "testMerchantRef1",
    });
    expect(test.body).toBe("[accepted]");
    expect(await view()).toMatchObject({ ready: true, webhookCheckedAt: expect.any(String) });
    // Entered again unchanged, the webhook still counts.
    expect(((await call(owner, "PUT", "/v1/admin/payments/adyen", credentials)).json() as OwnAdyenView).ready).toBe(
      true,
    );
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: ["adyen"] });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "adyen" })).statusCode).toBe(200);
    expect(await settings()).toMatchObject({
      ownProvider: { current: "adyen" },
      academyInvoices: true,
      invoicePayment: { available: false },
    });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toEqual({
      checkout: true,
      invoice: null,
      klarna: null,
    });

    // A purchase: a payment link on its merchant account with its key, no splits, Klarna blocked.
    const checkout = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(checkout.json().checkoutUrl, checkout.body).toMatch(/^https:\/\/test\.adyen\.link\/PLOWN\d+$/);
    const created = fake.created.at(-1)!;
    expect(created).toMatchObject({
      path: "/checkout/v71/paymentLinks",
      key: OWN.apiKey,
      body: { merchantAccount: OWN.merchantAccount, amount: { value: 4900, currency: "EUR" } },
    });
    expect(created.body.splits).toBeUndefined();
    expect(created.body.blockedPaymentMethods).toContain("klarna");
    const [order] = await ctx.services.sql<
      { id: string; linkId: string; stripeAccount: string; saleModel: string | null; commissionCents: number | null }[]
    >`
      select id, adyen_payment_link_id as link_id, stripe_account, sale_model, commission_cents from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({ stripeAccount: "organisation", saleModel: null, commissionCents: null });

    // Another merchant account, or another amount, books nothing.
    const auth = {
      eventCode: "AUTHORISATION",
      pspReference: "PSP0001",
      merchantReference: order!.id,
      amount: { value: 4900, currency: "EUR" },
      additionalData: { paymentLinkId: order!.linkId, shopperCountry: "NL" },
    };
    expect((await webhook(tenantId, { ...auth, merchantAccountCode: "SomeoneElseECOM" })).statusCode).toBe(200);
    expect((await webhook(tenantId, { ...auth, amount: { value: 100, currency: "EUR" } })).statusCode).toBe(200);
    expect(await statusOf(order!.id)).toBe("pending");
    // The platform's webhook isn't set up and doesn't know it either.
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/payments/adyen/webhook", payload: { notificationItems: [] } }))
        .statusCode,
    ).toBe(404);

    // Authorised: paid, Academy's invoice in its name, nothing in any marketplace balance; the same webhook again changes nothing.
    expect((await webhook(tenantId, auth)).body).toBe("[accepted]");
    expect((await webhook(tenantId, auth)).statusCode).toBe(200);
    expect(await statusOf(order!.id)).toBe("paid");
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });
    expect(
      await ctx.services.sql`select seller, gross_cents from marketplace_invoices where order_id = ${order!.id}`,
    ).toEqual([{ seller: "organisation", grossCents: 4900 }]);
    expect(await ctx.services.sql`select 1 from marketplace_entries where order_id = ${order!.id}`).toHaveLength(0);

    // A chargeback books nothing (no balance); a partial refund keeps access, the rest takes it away.
    expect(
      (
        await webhook(tenantId, {
          eventCode: "CHARGEBACK",
          pspReference: "CB0001",
          originalReference: "PSP0001",
          amount: { value: 4900, currency: "EUR" },
        })
      ).statusCode,
    ).toBe(200);
    expect(await statusOf(order!.id)).toBe("paid");
    await webhook(tenantId, {
      eventCode: "REFUND",
      pspReference: "RF0001",
      originalReference: "PSP0001",
      amount: { value: 1900, currency: "EUR" },
    });
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });
    await webhook(tenantId, {
      eventCode: "REFUND",
      pspReference: "RF0002",
      originalReference: "PSP0001",
      amount: { value: 3000, currency: "EUR" },
    });
    expect(await statusOf(order!.id)).toBe("refunded");
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: false });

    // Klarna: once the organisation says it is on at Adyen, the link carries the order's line; no address asked.
    expect(
      ((await call(owner, "PUT", "/v1/admin/payments/adyen/options", { klarna: true })).json() as OwnAdyenView).klarna,
    ).toBe(true);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: false });
    const second = await addUser(ctx.app, owner, "student");
    expect(
      (await call(second, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true }))
        .statusCode,
    ).toBe(200);
    expect(fake.created.at(-1)!.body).toMatchObject({ lineItems: [{ quantity: 1, amountIncludingTax: 4900 }] });
    expect(fake.created.at(-1)!.body.blockedPaymentMethods).toBeUndefined();

    // Course bundles and subscriptions don't run on Adyen; euros only here.
    const made = await call(owner, "POST", "/v1/admin/course-offers", {
      title: "Adyen bundle",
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
    expect((await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, { currency: "usd" })).statusCode).toBe(200);
    expect(
      (
        await call(second, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("adyen_currency");

    // Another HMAC key: the webhook has to prove itself again.
    expect(
      (
        (
          await call(owner, "PUT", "/v1/admin/payments/adyen", { ...credentials, hmacKey: "B2".repeat(32) })
        ).json() as OwnAdyenView
      ).ready,
    ).toBe(false);
    expect((await settings()).ownProvider).toMatchObject({ choices: [] });

    // Forgotten: back to Stripe, which isn't connected; its webhooks are no longer accepted.
    expect((await call(owner, "DELETE", "/v1/admin/payments/adyen")).statusCode).toBe(200);
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: [] });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toMatchObject({ checkout: false, klarna: null });
    expect((await webhook(tenantId, auth)).statusCode).toBe(404);
  });

  it("isn't offered where the platform lets no organisation sell with its own account", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true });
    const owner = await signup(ctx.app);
    expect((await call(owner, "GET", "/v1/admin/payments/adyen")).json()).toMatchObject({
      allowed: false,
      connected: false,
    });
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments/adyen", {
          live: false,
          merchantAccount: OWN.merchantAccount,
          apiKey: OWN.apiKey,
          hmacKey: HMAC,
        })
      ).json().error,
    ).toBe("own_not_allowed");
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});
