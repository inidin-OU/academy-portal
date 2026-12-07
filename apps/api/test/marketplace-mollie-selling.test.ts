// Selling through Mollie (ADR 0205): a payment read back without its webhook, the 89-day route limit, Klarna and
// agency sales. One part of the marketplace-mollie tests.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MarketplacePayouts,
  type AuthResponse,
  type MarketplaceStatementView,
  type MollieAccountView,
} from "@academy/contracts";
import { MOLLIE_SCOPES, mollieKeyHint } from "../src/payments/mollie.js";
import { prepareRun, type RunProvider } from "./prepare-run.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformJobRunner,
  publishOrganisation,
  runPlatformJob,
  setMarketplace,
  signup,
  type TestContext,
  payoutRuns,
} from "./helpers.js";
import { payouts } from "./marketplace-mollie-fixtures.js";

/** Mollie in the marketplace (ADR 0205): the platform's account, organisations connected by OAuth, payments, routes. */
const PLATFORM_KEY = "test_platformKey1234567890abcdef";
const APP = { clientId: "app_academyTest123", clientSecret: "secret_academy_app_1234567890" };
const IP = "198.51.100.92";
let ctx: TestContext,
  mollie: Server,
  // Payment ids are unique in orders: this part counts from 2000, apart from the other Mollie test parts.
  n = 2000;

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

/** Mollie's webhook: only the payment's id, form-encoded. */
const webhook = (orderId: string, paymentId: string) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/payments/mollie/webhook/${orderId}`,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: `id=${paymentId}`,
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
/** The payout settings as the admin console saves them (ADR 0205): the platform_marketplace row. */
async function savePayouts(input: Record<string, unknown>) {
  const p = MarketplacePayouts.parse(input);
  await ctx.services.sql`update platform_marketplace set providers = ${p.providers}::text[],
    stripe_dashboard = ${p.stripe.dashboard}, stripe_losses = ${p.stripe.losses}, stripe_agency_charge = ${p.stripe.agencyCharge},
    commission_bps = ${p.commission.bps}, commission_fixed_cents = ${p.commission.fixedCents}, stripe_fees_by = ${p.commission.providerFeesBy},
    hold_days = ${p.holdDays}, payout_interval = ${p.interval}, payout_minimum_cents = ${p.minimumCents}, payout_release = ${p.release},
    refund_commission = ${p.refundCommission}, dispute_costs_by = ${p.disputeCostsBy}, claim_days = ${p.claimDays}, statements = ${p.statements},
    refund_limit_buyer = ${p.refundLimit.buyer}, refund_limit_organisation = ${p.refundLimit.organisation}, refund_limit_days = ${p.refundLimit.days},
    seller_required = ${p.sellerRequired}::text[],
    payout_debtor_name = ${p.payoutAccount?.name ?? null}, payout_debtor_iban = ${p.payoutAccount?.iban ?? null}, payout_debtor_bic = ${p.payoutAccount?.bic ?? null},
    invoicing = ${p.invoicing}, klarna = ${p.klarna}::text[], issuer_name = ${p.issuer?.name ?? null}, issuer_address = ${p.issuer?.address ?? null},
    issuer_vat_number = ${p.issuer?.vatNumber ?? null}, issuer_registration = ${p.issuer?.registrationNumber ?? null}, updated_at = now()`;
}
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
/** Prepares a payout run as the admin console does, and returns it as the runs view shows it. */
async function prepare(provider: RunProvider) {
  const { runId } = await prepareRun(ctx.services.sql, null, provider);
  return (await payoutRuns(ctx.services.sql)).find((r) => r.id === runId)!;
}
/** Releases a provider's run through the platform job the admin console asks for (ADR 0262), and returns the run. */
async function releaseByJob(runId: string) {
  const job = await runPlatformJob(ctx, platformJobRunner(ctx), "payout_run_release", { runId });
  expect(job.status, job.errorDetail ?? "").toBe("done");
  return (await payoutRuns(ctx.services.sql)).find((r) => r.id === runId)!;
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

describe("selling through Mollie (ADR 0205)", () => {
  it("reads back a payment whose webhook never came, as after a maintenance lock (ADR 0284)", async () => {
    await savePayouts(payouts(["mollie", "manual"]));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { course, buyer } = await shop();
    expect(
      (await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true }))
        .statusCode,
    ).toBe(200);
    const [order] = await ctx.services.sql<
      { id: string; molliePaymentId: string }[]
    >`select id, mollie_payment_id from orders where course_id = ${course.id}`;
    Object.assign(fake.payments.get(order!.molliePaymentId)!, {
      status: "paid",
      paidAt: new Date().toISOString(),
      countryCode: "NL",
    });
    // Only a few minutes after the checkout: before that the webhook is still on its way.
    await ctx.app.readBackPayments();
    expect((await ctx.services.sql`select status from orders where id = ${order!.id}`)[0]).toMatchObject({
      status: "pending",
    });
    await ctx.services.sql`update orders set created_at = now() - interval '10 minutes' where id = ${order!.id}`;
    await ctx.app.readBackPayments();
    expect((await ctx.services.sql`select status from orders where id = ${order!.id}`)[0]).toMatchObject({
      status: "paid",
    });
    const [enrolled] = await ctx.services
      .sql`select 1 from course_enrollments where course_id = ${course.id} and user_id = ${buyer.user.id} and status = 'active'`;
    expect(enrolled).toBeTruthy();
  });

  it("routes only payments of the last 89 days and books back what it can't route", async () => {
    const { owner, course, buyer } = await shop(2900);
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, payout_provider) values (${owner.user.tenantId}, 'mollie')
      on conflict (tenant_id) do update set payout_provider = 'mollie'`;
    await connectMollie(owner, "resale2");
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; molliePaymentId: string }[]
    >`select id, mollie_payment_id from orders where course_id = ${course.id}`;
    Object.assign(fake.payments.get(order!.molliePaymentId)!, { status: "paid", paidAt: new Date().toISOString() });
    await webhook(order!.id, order!.molliePaymentId);
    await ctx.services.sql`update orders set paid_at = now() - interval '100 days' where id = ${order!.id}`;
    const run = await releaseByJob((await prepare("mollie")).id);
    expect(run.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({
      status: "failed",
      failedReason: expect.stringContaining("89 days"),
    });
    const st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBeGreaterThan(0);
  });

  it("Klarna: only where the host turned it on for Mollie, with the order's line and the payer's billing address", async () => {
    const { course, buyer } = await shop(2900);
    const payer = {
      givenName: "Kim",
      familyName: "Koper",
      line1: "Keizersgracht 9",
      line2: "3 hoog",
      postalCode: "1015 CJ",
      city: "Amsterdam",
      country: "NL",
    };
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toBeNull();
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).json().error,
    ).toBe("klarna_unavailable");
    await savePayouts({ ...payouts(["mollie", "manual"]), klarna: ["mollie", "stripe"] });
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: true });
    // An address that isn't one is refused by Academy, before Mollie.
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: { ...payer, country: "Netherlands" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).statusCode,
    ).toBe(200);
    const [order] = await ctx.services.sql<
      { id: string; molliePaymentId: string }[]
    >`select id, mollie_payment_id from orders where course_id = ${course.id}`;
    expect(fake.created.at(-1)!.body).toMatchObject({
      method: "klarna",
      lines: [
        {
          type: "digital",
          description: "Mollie course",
          quantity: 1,
          unitPrice: { currency: "EUR", value: "29.00" },
          totalAmount: { currency: "EUR", value: "29.00" },
        },
      ],
      billingAddress: {
        givenName: "Kim",
        familyName: "Koper",
        email: buyer.user.email,
        streetAndNumber: "Keizersgracht 9",
        streetAdditional: "3 hoog",
        postalCode: "1015 CJ",
        city: "Amsterdam",
        country: "NL",
      },
    });
    Object.assign(fake.payments.get(order!.molliePaymentId)!, { status: "paid", paidAt: new Date().toISOString() });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toBe("paid");
    const [inv] = await ctx.services
      .sql`select buyer_name, buyer_address, buyer_country from marketplace_invoices where order_id = ${order!.id}`;
    expect(inv).toEqual({
      buyerName: "Kim Koper",
      buyerAddress: "Keizersgracht 9\n3 hoog\n1015 CJ Amsterdam",
      buyerCountry: "NL",
    });
    // A purchase without Klarna stays as it was: Mollie's page with its methods.
    const other = await shop(1900);
    await call(other.buyer, "POST", `/v1/courses/${other.course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(fake.created.at(-1)!.body.method).toBeUndefined();
    expect(fake.created.at(-1)!.body.lines).toBeUndefined();
    await savePayouts(payouts(["mollie", "manual"]));
  });

  it("agency: the payment is taken on the organisation's account with the commission as application fee, which a refund doesn't return", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    // Not connected: the organisation can't sell through Mollie as agency yet.
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    await connectMollie(owner, "agency1");
    // The same Mollie account can't serve a second organisation.
    const other = await shop();
    const { url } = (await call(other.owner, "POST", "/v1/admin/marketplace/mollie/connect")).json() as { url: string };
    const taken = await ctx.app.inject({
      method: "GET",
      url: `/v1/payments/mollie/oauth?code=code_agency1&state=${encodeURIComponent(new URL(url).searchParams.get("state")!)}`,
    });
    expect(taken.headers.location).toContain("mollie=taken");
    // A forged state gets nowhere.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/payments/mollie/oauth?code=code_x&state=${owner.user.tenantId}.x.9999999999.forged`,
        })
      ).statusCode,
    ).toBe(404);

    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      {
        id: string;
        molliePaymentId: string;
        stripeAccount: string;
        mollieOrganization: string;
        commissionCents: number;
      }[]
    >`
      select id, mollie_payment_id, stripe_account, mollie_organization, commission_cents from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({
      stripeAccount: "connected",
      mollieOrganization: "org_agency1",
      commissionCents: 540,
    });
    expect(fake.created.at(-1)).toMatchObject({
      token: "access_agency1",
      body: { profileId: "pfl_seller", testmode: true, applicationFee: { amount: { currency: "EUR", value: "5.40" } } },
    });

    Object.assign(fake.payments.get(order!.molliePaymentId)!, { status: "paid", paidAt: new Date().toISOString() });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toBe("paid");
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    const sale = st.entries.find((e) => e.kind === "sale")!;
    // As seller the organisation owes the tax: its share is the gross price less the commission.
    expect(sale).toMatchObject({ grossCents: 4900, commissionCents: 540, shareCents: 4900 - 540 });
    // Mollie settled the share with the organisation: nothing to pay out.
    expect(st.balance.totalCents).toBe(0);

    Object.assign(fake.payments.get(order!.molliePaymentId)!, { amountRefunded: { currency: "EUR", value: "49.00" } });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toBe("paid, refunded");
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.find((e) => e.kind === "refund")).toMatchObject({ grossCents: -4900, commissionCents: 0 });
    expect(st.balance.totalCents).toBe(0);
    const [refunded] = await ctx.services.sql`select 1 from orders where id = ${order!.id} and status = 'refunded'`;
    expect(refunded).toBeTruthy();

    // Disconnecting withdraws the platform's access at Mollie too.
    const off = (await call(owner, "DELETE", "/v1/admin/marketplace/mollie")).json() as MollieAccountView;
    expect(off.organizationId).toBeNull();
    expect(fake.revoked).toContain("refresh_agency1");
  });
});
