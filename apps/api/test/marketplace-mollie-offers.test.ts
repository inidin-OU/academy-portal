// Course bundles and subscriptions through Mollie on the organisation's own account (ADR 0270). One part of the
// marketplace-mollie tests.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AuthResponse, type MollieAccountView } from "@academy/contracts";
import { MOLLIE_SCOPES, mollieKeyHint } from "../src/payments/mollie.js";
import { localDay } from "../src/time/calendar.js";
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

/** Mollie in the marketplace (ADR 0205): the platform's account, organisations connected by OAuth, payments, routes. */
const PLATFORM_KEY = "test_platformKey1234567890abcdef";
const APP = { clientId: "app_academyTest123", clientSecret: "secret_academy_app_1234567890" };
const IP = "198.51.100.92";
let ctx: TestContext,
  mollie: Server,
  n = 0;

/** The double: organisations by credential, payments with their state, routes and the OAuth tokens. */
const fake = {
  payments: new Map<string, Record<string, any>>(),
  created: [] as { token: string; body: Record<string, any>; idempotency: string | undefined }[],
  routes: [] as { paymentId: string; body: Record<string, any>; idempotency: string | undefined }[],
  chargebacks: new Map<string, { id: string; amount: { currency: string; value: string }; reversedAt?: string }[]>(),
  failRoutes: false,
  revoked: [] as string[],
  /** What Mollie grants at the next connection (ADR 0270): all the app asks for unless a test says less. */
  scope: MOLLIE_SCOPES.join(" "),
  customers: new Map<string, Record<string, any>>(),
  subscriptions: new Map<string, Record<string, any>>(),
  subscriptionPayments: new Map<string, Record<string, any>[]>(),
  keys: [] as (string | undefined)[],
  patches: [] as Record<string, any>[],
};

function fakeMollie(): Server {
  return createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/hal+json" });
        res.end(JSON.stringify(data));
      };
      const auth = req.headers.authorization ?? "";
      const token = auth.replace(/^Bearer /, "");
      const url = req.url!.split("?")[0]!;
      if (url === "/oauth2/tokens") {
        if (auth !== `Basic ${Buffer.from(`${APP.clientId}:${APP.clientSecret}`).toString("base64")}`)
          return json(401, { error: "invalid_client" });
        const form = new URLSearchParams(body);
        if (req.method === "DELETE") {
          fake.revoked.push(form.get("token")!);
          res.writeHead(204);
          return res.end();
        }
        // The code names the organisation: code_<org> gives refresh_<org> and access_<org>.
        const org =
          form.get("grant_type") === "authorization_code"
            ? form.get("code")!.replace(/^code_/, "")
            : form.get("refresh_token")!.replace(/^refresh_/, "");
        return json(200, {
          access_token: `access_${org}`,
          refresh_token: `refresh_${org}`,
          expires_in: 3600,
          token_type: "bearer",
          scope: fake.scope,
        });
      }
      if (token.includes("bad"))
        return json(401, {
          status: 401,
          title: "Unauthorized Request",
          detail: "Missing authentication, or failed to authenticate",
        });
      if (url === "/v2/organizations/me")
        return json(
          200,
          token === PLATFORM_KEY
            ? { id: "org_platform", name: "Platform B.V." }
            : { id: `org_${token.replace(/^access_/, "")}`, name: "Seller B.V." },
        );
      if (url === "/v2/onboarding/me")
        return json(200, { status: "completed", canReceivePayments: true, canReceiveSettlements: true });
      if (url === "/v2/profiles")
        return json(200, { _embedded: { profiles: [{ id: "pfl_seller", status: "verified" }] } });
      if (url === "/v2/payments" && req.method === "POST") {
        const id = `tr_m${++n}`;
        const b = JSON.parse(body);
        fake.created.push({ token, body: b, idempotency: req.headers["idempotency-key"] as string | undefined });
        fake.payments.set(id, {
          id,
          status: "open",
          amount: b.amount,
          metadata: b.metadata,
          customerId: b.customerId,
          sequenceType: b.sequenceType ?? "oneoff",
          ...(b.method ? { method: b.method, billingAddress: b.billingAddress } : {}),
          _links: { checkout: { href: `https://www.mollie.test/checkout/${id}` } },
        });
        return json(201, fake.payments.get(id));
      }
      const pay = url.match(/^\/v2\/payments\/(tr_[A-Za-z0-9]+)(\/(routes|chargebacks))?$/);
      if (pay) {
        const p = fake.payments.get(pay[1]!);
        if (!p) return json(404, { status: 404, detail: "No payment exists with token" });
        if (pay[3] === "chargebacks")
          return json(200, { _embedded: { chargebacks: fake.chargebacks.get(p.id) ?? [] } });
        if (pay[3] === "routes") {
          if (fake.failRoutes)
            return json(422, { status: 422, detail: "The routed amount exceeds the payment amount" });
          fake.routes.push({
            paymentId: p.id,
            body: JSON.parse(body),
            idempotency: req.headers["idempotency-key"] as string | undefined,
          });
          return json(201, { resource: "route", id: `rt_${fake.routes.length}` });
        }
        return json(200, p);
      }
      // Customers and subscriptions on an organisation's account (ADR 0270).
      const key = req.headers["idempotency-key"] as string | undefined;
      if (url === "/v2/customers" && req.method === "POST") {
        const id = `cst_${++n}`;
        fake.customers.set(id, { id, token, ...JSON.parse(body) });
        fake.keys.push(key);
        return json(201, { id });
      }
      const sub = url.match(/^\/v2\/customers\/(cst_\w+)\/subscriptions(?:\/(sub_\w+))?(\/payments)?$/);
      if (sub) {
        const [, customerId, subId, list] = sub;
        if (!subId && req.method === "GET")
          return json(200, {
            _embedded: { subscriptions: [...fake.subscriptions.values()].filter((x) => x.customerId === customerId) },
          });
        if (!subId && req.method === "POST") {
          const id = `sub_${++n}`;
          fake.subscriptions.set(id, { id, customerId, status: "active", token, ...JSON.parse(body) });
          fake.keys.push(key);
          return json(201, fake.subscriptions.get(id));
        }
        const found = fake.subscriptions.get(subId!);
        if (!found || found.customerId !== customerId)
          return json(404, { status: 404, detail: "No subscription exists with token" });
        if (list) return json(200, { _embedded: { payments: fake.subscriptionPayments.get(subId!) ?? [] } });
        if (req.method === "PATCH") {
          const b = JSON.parse(body);
          fake.patches.push(b);
          found.amount = b.amount;
          return json(200, found);
        }
        if (req.method === "DELETE") {
          found.status = "canceled";
          found.canceledAt = new Date().toISOString();
          return json(200, found);
        }
        return json(200, found);
      }
      json(404, { status: 404, detail: "not in the double" });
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

/** An organisation with a paid course (49 €) its members buy. */
async function shop(priceCents = 4900) {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Mollie course");
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  expect(
    (
      await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
        listedPublicly: true,
        priceCents,
        currency: "eur",
        access: "restricted",
      })
    ).statusCode,
  ).toBe(200);
  const buyer = await addUser(ctx.app, owner, "student");
  return { owner, course, buyer };
}

/** The organisation's admin connects its Mollie account: Mollie's consent screen, then its redirect with a code. */
async function connectMollie(owner: AuthResponse, org: string) {
  const { url } = (await call(owner, "POST", "/v1/admin/marketplace/mollie/connect")).json() as { url: string };
  const auth = new URL(url);
  expect(auth.origin + auth.pathname).toBe("https://my.mollie.test/oauth2/authorize");
  expect(auth.searchParams.get("client_id")).toBe(APP.clientId);
  expect(auth.searchParams.get("scope")).toContain("payments.write");
  const back = await ctx.app.inject({
    method: "GET",
    url: `/v1/payments/mollie/oauth?code=code_${org}&state=${encodeURIComponent(auth.searchParams.get("state")!)}`,
  });
  expect(back.statusCode).toBe(302);
  expect(back.headers.location).toContain("/admin/sales?mollie=done");
  return auth.searchParams.get("state")!;
}

// ── The admin console's side: it writes these rows itself, and asks the portal for releases by platform jobs ──
/** Switches the marketplace on or off, with who sells, as the admin console does (ADR 0200). */
const saveMarketplace = (m: {
  enabled: boolean;
  allowOwn: boolean;
  allowMarketplace: boolean;
  saleModel?: "agency" | "resale";
}) => ctx.services.sql`
  update platform_marketplace set enabled_at = case when ${m.enabled}::boolean and not enabled then now() else enabled_at end,
    enabled = ${m.enabled}, allow_own = ${m.allowOwn}, allow_marketplace = ${m.allowMarketplace}, sale_model = coalesce(${m.saleModel ?? null}, sale_model), updated_at = now()`;
/** The tax rates for Academy's own invoices, as the admin console saves them (ADR 0205). */
async function saveTaxRates(rates: { country: string; kind: string; rateBps: number }[]) {
  await ctx.services.sql.begin(async (tx) => {
    await tx`delete from marketplace_tax_rates`;
    for (const r of rates)
      await tx`insert into marketplace_tax_rates (country, kind, rate_bps) values (${r.country}, ${r.kind}, ${r.rateBps})`;
  });
}

beforeAll(async () => {
  mollie = fakeMollie();
  await new Promise<void>((r) => mollie.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    mollieApiUrl: `http://127.0.0.1:${(mollie.address() as AddressInfo).port}`,
    mollieOauthUrl: "https://my.mollie.test",
    webUrl: "https://academy.example.com",
  });
  // No Stripe here: the marketplace sells through Mollie only.
  await ctx.services.sql`delete from platform_stripe`;
  await ctx.services.sql`delete from platform_mollie`;
  await ctx.services.platformStripe.refresh();
  await ctx.services.platformMollie.refresh();
  await saveTaxRates([{ country: "*", kind: "*", rateBps: 2400 }]);
  // The platform's Mollie account and OAuth app as the admin console keeps them: sealed (Platform → Finanzen → Mollie).
  await ctx.services.sql`
    insert into platform_mollie (id, api_key, client_id, client_secret, key_hint, organization_id, organization_name, testmode)
    values (true, ${ctx.services.kms.sealSecret(PLATFORM_KEY)}, ${APP.clientId}, ${ctx.services.kms.sealSecret(APP.clientSecret)}, ${mollieKeyHint(PLATFORM_KEY)},
            'org_platform', 'Platform B.V.', true)`;
  // The portal reads it again every minute; here at once.
  await ctx.services.platformMollie.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_mollie`;
  await setMarketplace(ctx, { enabled: false });
  await ctx.services.sql`update platform_marketplace set providers = '{stripe,manual}', invoicing = 'stripe'`;
  await ctx?.close();
  mollie?.close();
});

/**
 * A date some months later, as Postgres adds months (`+ interval '3 months'`): at the end of a shorter
 * month it stays there (29 November + 3 months is 28 February), where setUTCMonth would run on into March.
 */
function plusMonths(from: string | Date, months: number): Date {
  const d = new Date(from);
  // fixed clock: the same calendar rule as the code (addInterval), on a date the test gives
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  // fixed clock: the last day of the target month, by the same rule
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

describe("Course bundles and subscriptions through Mollie on the organisation's own account (ADR 0270)", () => {
  it("asks for the subscription scopes, sells a subscription on the mandate of the first payment, invoices each period, takes vouchers, refunds and cancellation", async () => {
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    const { owner, course, buyer } = await shop(4900);
    const offer = async (interval: "once" | "month", amountCents = 2000) => {
      const made = await call(owner, "POST", "/v1/admin/course-offers", {
        title: `Mollie ${interval}`,
        summary: "",
        courseIds: [course.id],
        amountCents,
        currency: "eur",
        interval,
      });
      expect(made.statusCode, made.body).toBe(201);
      return made.json().offer as { id: string };
    };
    const publish = (id: string) => call(owner, "PUT", `/v1/admin/course-offers/${id}/status`, { status: "published" });
    const mine = async (id: string, u = buyer) =>
      ((await call(u, "GET", "/v1/me/course-offers")).json().purchases as any[]).find((x) => x.id === id);
    const offerHook = (purchaseId: string, paymentId: string) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/payments/mollie/offer-webhook/${owner.user.tenantId}/${purchaseId}`,
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: `id=${paymentId}`,
      });
    const monthly = await offer("month");
    const bundle = await offer("once");

    // Connected before ADR 0270, without the subscription scopes: bundles yes, subscriptions only after connecting again.
    fake.scope = "payments.read payments.write";
    await connectMollie(owner, "sub1");
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "mollie" })).statusCode).toBe(200);
    expect(((await call(owner, "GET", "/v1/admin/marketplace/mollie")).json() as MollieAccountView).subscriptions).toBe(
      false,
    );
    expect((await publish(monthly.id)).json().error).toBe("mollie_reconnect_required");
    expect((await publish(bundle.id)).statusCode).toBe(200);
    fake.scope = MOLLIE_SCOPES.join(" ");
    await connectMollie(owner, "sub1");
    expect(((await call(owner, "GET", "/v1/admin/marketplace/mollie")).json() as MollieAccountView).subscriptions).toBe(
      true,
    );
    expect((await publish(monthly.id)).statusCode).toBe(200);

    // The first payment, on the buyer as the organisation's customer, gives the mandate.
    const started = await call(buyer, "POST", `/v1/course-offers/${monthly.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(started.statusCode, started.body).toBe(200);
    const { purchaseId, checkoutUrl } = started.json() as { purchaseId: string; checkoutUrl: string };
    expect(checkoutUrl).toMatch(/^https:\/\/www\.mollie\.test\/checkout\/tr_/);
    const first = fake.created.at(-1)!;
    expect(first.token).toBe("access_sub1");
    expect(first.idempotency).toBe(`course-offer-${purchaseId}`);
    expect(first.body).toMatchObject({
      amount: { currency: "EUR", value: "20.00" },
      sequenceType: "first",
      customerId: expect.stringMatching(/^cst_/),
      profileId: "pfl_seller",
      testmode: true,
      metadata: { academy_offer_purchase: purchaseId },
    });
    expect(first.body.webhookUrl).toMatch(
      new RegExp(`/v1/payments/mollie/offer-webhook/${owner.user.tenantId}/${purchaseId}$`),
    );
    expect(first.body.applicationFee).toBeUndefined();
    const [row] = await ctx.services.sql<{ paymentProvider: string; stripeAccount: string; checkoutId: string }[]>`
      select payment_provider, stripe_account, checkout_id from course_offer_purchases where id = ${purchaseId}`;
    expect(row).toMatchObject({ paymentProvider: "mollie", stripeAccount: "org_sub1" });
    expect((await mine(purchaseId)).status).toBe("pending");

    // Paid: access, the subscription on its mandate, charged a few days before the next period, and Academy's invoice.
    const paidAt = new Date();
    Object.assign(fake.payments.get(row!.checkoutId)!, {
      status: "paid",
      paidAt: paidAt.toISOString(),
      mandateId: "mdt_1",
      countryCode: "NL",
    });
    expect((await offerHook(purchaseId, row!.checkoutId)).json().outcome).toBe("course offer reconciled");
    const [subscription] = [...fake.subscriptions.values()].filter(
      (x) => x.metadata?.academy_offer_purchase === purchaseId,
    );
    expect(subscription).toMatchObject({
      mandateId: "mdt_1",
      interval: "1 month",
      amount: { currency: "EUR", value: "20.00" },
      profileId: "pfl_seller",
      testmode: true,
    });
    const nextPeriod = plusMonths(paidAt, 1);
    // fixed clock: both sides from the same date. Mollie reads its startDate in its own zone (Europe/Amsterdam,
    // ADR 0535): a UTC day would be the day before between 23:00 and 24:00 UTC.
    expect(subscription!.startDate).toBe(localDay("Europe/Amsterdam", new Date(nextPeriod.getTime() - 5 * 86_400_000)));
    expect(fake.keys).toContain(`course-offer-subscription-${purchaseId}`);
    // Its id lost (an uncertain creation): read again, the one made before is found, none made twice.
    await ctx.services.sql`update course_offer_purchases set subscription_id = null where id = ${purchaseId}`;
    await offerHook(purchaseId, row!.checkoutId);
    expect(
      [...fake.subscriptions.values()].filter((x) => x.metadata?.academy_offer_purchase === purchaseId),
    ).toHaveLength(1);
    let view = await mine(purchaseId);
    expect(view).toMatchObject({
      provider: "mollie",
      status: "active",
      access: true,
      cancelAtPeriodEnd: false,
      subscriptionStatus: "active",
    });
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });
    const [invoice] = await ctx.services.sql<{ seller: string; grossCents: number; number: string }[]>`
      select i.seller, i.gross_cents, i.number from marketplace_invoices i join course_offer_payments x on x.id = i.offer_payment_id where x.purchase_id = ${purchaseId}`;
    expect(invoice).toMatchObject({ seller: "organisation", grossCents: 2000, number: expect.stringMatching(/^INV-/) });
    expect(view.payments[0].documentUrl).toContain("/v1/marketplace/invoices/");
    const pdf = await ctx.app.inject({
      method: "GET",
      url: new URL(view.payments[0].documentUrl).pathname + new URL(view.payments[0].documentUrl).search,
      headers: bearer(buyer.token),
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");

    // The next month's payment pays the next period, with its own invoice.
    fake.subscriptionPayments.set(subscription!.id, [
      {
        id: "tr_period2",
        status: "paid",
        paidAt: new Date().toISOString(),
        amount: { currency: "EUR", value: "20.00" },
        subscriptionId: subscription!.id,
        customerId: subscription!.customerId,
        createdAt: new Date().toISOString(),
      },
    ]);
    await offerHook(purchaseId, "tr_period2");
    view = await mine(purchaseId);
    expect(view.payments).toHaveLength(2);
    const twoMonths = plusMonths(paidAt, 2);
    // fixed clock: both sides from the same date
    expect(new Date(view.accessUntil).toISOString().slice(0, 10)).toBe(twoMonths.toISOString().slice(0, 10));
    expect(
      await ctx.services
        .sql`select 1 from marketplace_invoices i join course_offer_payments x on x.id = i.offer_payment_id where x.purchase_id = ${purchaseId}`,
    ).toHaveLength(2);

    // A voucher on the running subscription: Academy lowers the next payments' amount at Mollie, and raises it back after.
    const voucher = (
      await call(owner, "POST", "/v1/admin/vouchers", {
        amountOffCents: 500,
        currency: "eur",
        appliesTo: "offer",
        duration: "months",
        durationMonths: 2,
      })
    ).json().voucher;
    const redeemed = await call(buyer, "POST", `/v1/me/course-offers/${purchaseId}/voucher`, { code: voucher.code });
    expect(redeemed.statusCode, redeemed.body).toBe(200);
    expect(fake.patches.at(-1)).toMatchObject({ amount: { currency: "EUR", value: "15.00" } });
    const list = fake.subscriptionPayments.get(subscription!.id)!;
    for (const id of ["tr_period3", "tr_period4"])
      list.push({
        id,
        status: "paid",
        paidAt: new Date().toISOString(),
        amount: { currency: "EUR", value: "15.00" },
        subscriptionId: subscription!.id,
        createdAt: new Date().toISOString(),
      });
    await offerHook(purchaseId, "tr_period4");
    expect(fake.patches.at(-1)).toMatchObject({ amount: { currency: "EUR", value: "20.00" } });
    // A voucher that would leave less than Mollie takes is refused.
    const tooMuch = (await call(owner, "POST", "/v1/admin/vouchers", { percentOff: 99, appliesTo: "offer" })).json()
      .voucher;
    const other = await addUser(ctx.app, owner, "student");
    expect(
      (
        await call(other, "POST", `/v1/course-offers/${monthly.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          voucher: tooMuch.code,
        })
      ).json().error,
    ).toBe("voucher_minimum");

    // A full refund of the last period takes that period away again; a partial one wouldn't.
    Object.assign(list.at(-1)!, { amountRefunded: { currency: "EUR", value: "15.00" } });
    await offerHook(purchaseId, "tr_period4");
    const three = plusMonths(paidAt, 3);
    // fixed clock: both sides from the same date
    expect(new Date((await mine(purchaseId)).accessUntil).toISOString().slice(0, 10)).toBe(
      three.toISOString().slice(0, 10),
    );

    // The account can't go while it runs the subscription; Mollie has no billing portal.
    expect((await call(owner, "DELETE", "/v1/admin/marketplace/mollie")).json().error).toBe("mollie_in_use");
    expect((await call(buyer, "POST", `/v1/me/course-offers/${purchaseId}/billing`)).json().error).toBe(
      "billing_portal_unavailable",
    );
    // Cancelled: Mollie charges nothing more; the paid period stays.
    const cancelled = await call(buyer, "POST", `/v1/me/course-offers/${purchaseId}/cancel`);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(fake.subscriptions.get(subscription!.id)!.status).toBe("canceled");
    expect(await mine(purchaseId)).toMatchObject({
      status: "active",
      access: true,
      cancelAtPeriodEnd: true,
      subscriptionStatus: "canceled",
    });

    // A bundle with a voucher for all of it: nothing to pay, active at once, with an invoice of 0.
    const all = (await call(owner, "POST", "/v1/admin/vouchers", { percentOff: 100, appliesTo: "offer" })).json()
      .voucher;
    const lucky = await addUser(ctx.app, owner, "student");
    const free = await call(lucky, "POST", `/v1/course-offers/${bundle.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
      voucher: all.code,
    });
    expect(free.statusCode, free.body).toBe(200);
    expect(free.json().checkoutUrl).toContain("/purchases?offer=");
    expect(await mine(free.json().purchaseId, lucky)).toMatchObject({
      provider: "mollie",
      status: "active",
      access: true,
      payments: [expect.objectContaining({ amountCents: 0 })],
    });
    expect(
      await ctx.services
        .sql`select 1 from marketplace_invoices i join course_offer_payments x on x.id = i.offer_payment_id
      where x.purchase_id = ${free.json().purchaseId} and i.gross_cents = 0`,
    ).toHaveLength(1);

    // Nothing runs on the account any more: it may go, and its own sales go back to Stripe.
    expect((await call(owner, "DELETE", "/v1/admin/marketplace/mollie")).statusCode).toBe(200);
    expect((await publish((await offer("once")).id)).json().error).toBe("own_stripe_required");
  });
});
