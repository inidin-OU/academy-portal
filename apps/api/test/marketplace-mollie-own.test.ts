// Payout runs the admin console releases by platform jobs, and Mollie on the organisation's own account (ADR 0268).
// One part of the marketplace-mollie tests.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MarketplacePayouts,
  type AuthResponse,
  type MollieAccountView,
  type PaymentSettingsView,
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
import type { MemoryMailer } from "../src/mail/mailer.js";
import { payouts } from "./marketplace-mollie-fixtures.js";

/** Mollie in the marketplace (ADR 0205): the platform's account, organisations connected by OAuth, payments, routes. */
const PLATFORM_KEY = "test_platformKey1234567890abcdef";
const APP = { clientId: "app_academyTest123", clientSecret: "secret_academy_app_1234567890" };
const IP = "198.51.100.92";
let ctx: TestContext,
  mollie: Server,
  // Payment ids are unique in orders: this part counts from 3000, apart from the other Mollie test parts.
  n = 3000;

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
          // Route ids are unique in the database: this part counts from 3000, apart from the other Mollie test parts.
          return json(201, { resource: "route", id: `rt_${3000 + fake.routes.length}` });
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
/** Cancels a prepared run as the admin console does. */
async function cancel(runId: string) {
  await ctx.services
    .sql`update marketplace_payout_runs set status = 'cancelled', cancelled_at = now() where id = ${runId} and status = 'prepared'`;
  await ctx.services.sql`update marketplace_payouts set status = 'cancelled' where run_id = ${runId}`;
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

describe("payout runs released by the admin console (platform jobs, ADR 0262)", () => {
  it("reminds withheld organisations, releases a Mollie run once, and leaves Stripe and manual runs to the console", async () => {
    await savePayouts(payouts(["mollie", "manual"]));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop(2500);
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; molliePaymentId: string }[]
    >`select id, mollie_payment_id from orders where course_id = ${course.id}`;
    Object.assign(fake.payments.get(order!.molliePaymentId)!, {
      status: "paid",
      paidAt: new Date().toISOString(),
      countryCode: "NL",
    });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toBe("paid");
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, payout_provider) values (${owner.user.tenantId}, 'mollie')
      on conflict (tenant_id) do update set payout_provider = 'mollie'`;
    const jobs = platformJobRunner(ctx);

    // Not connected yet: withheld, and the console asks for the reminder.
    const withheld = await prepare("mollie");
    expect(withheld.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({ status: "withheld" });
    const mails = ctx.services.mailer as MemoryMailer,
      before = mails.sent.length;
    expect(await runPlatformJob(ctx, jobs, "remind_sellers", { runId: withheld.id })).toMatchObject({
      status: "done",
      result: { organisations: 1 },
    });
    expect(mails.sent.slice(before).some((m) => m.to === owner.user.email)).toBe(true);
    await cancel(withheld.id);

    await connectMollie(owner, "jobs1");
    const run = await prepare("mollie");
    const routes = fake.routes.length;
    const released = await runPlatformJob(ctx, jobs, "payout_run_release", { runId: run.id });
    expect(released.status, released.errorDetail ?? "").toBe("done");
    const ours = (released.result!.payouts as { tenantId: string }[]).find((p) => p.tenantId === owner.user.tenantId);
    expect(ours).toMatchObject({
      status: "paid",
      amountCents: run.payouts.find((p) => p.tenantId === owner.user.tenantId)!.amountCents,
      currency: "eur",
      providerReference: expect.stringMatching(/^rt_/),
    });
    expect(fake.routes.length).toBe(routes + 1);
    // Asked again (a second click, a retry): refused before anything is paid.
    expect(await runPlatformJob(ctx, jobs, "payout_run_release", { runId: run.id })).toMatchObject({
      status: "failed",
      error: "payout_run_not_prepared",
    });
    expect(fake.routes.length).toBe(routes + 1);
    const [logged] = await ctx.services.sql<
      { details: Record<string, unknown> }[]
    >`select details from platform_audit_log where action = 'platform.payout_run_released' and target = ${`payout_run:${run.id}`}`;
    expect(logged!.details).toMatchObject({ operator: "support@console.test" });

    const manual = await prepare("manual");
    expect(await runPlatformJob(ctx, jobs, "payout_run_release", { runId: manual.id })).toMatchObject({
      status: "failed",
      error: "wrong_provider",
    });
    expect(
      (
        await ctx.services.sql<{ status: string }[]>`select status from marketplace_payout_runs where id = ${manual.id}`
      )[0]!.status,
    ).toBe("prepared");
    await cancel(manual.id);
    expect(
      await runPlatformJob(ctx, jobs, "payout_run_release", { runId: "00000000-0000-4000-8000-000000000000" }),
    ).toMatchObject({ status: "failed", error: "not_found" });
  });
});

describe("Mollie on the organisation's own account (ADR 0268)", () => {
  it("connects its account, sells with it without a fee, invoices in its name, takes refunds and Klarna, and falls back to Stripe when disconnected", async () => {
    // No marketplace: every organisation sells with its own account (ADR 0200).
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    const { owner, course, buyer } = await shop(4900);
    const settings = async () => (await call(owner, "GET", "/v1/admin/payments")).json() as PaymentSettingsView;
    expect((await call(owner, "GET", "/v1/admin/marketplace/mollie")).json() as MollieAccountView).toMatchObject({
      allowed: true,
      platformReady: true,
      use: "own",
      organizationId: null,
    });
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: [] });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "mollie" })).json().error).toBe(
      "own_provider_unavailable",
    );

    // Connected through the platform's Connect app: Mollie is the one to choose.
    await connectMollie(owner, "own1");
    expect(await settings()).toMatchObject({ ownProvider: { current: "stripe", choices: ["mollie"] } });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toMatchObject({ checkout: false });
    expect((await call(owner, "PUT", "/v1/admin/payments/own-provider", { provider: "mollie" })).statusCode).toBe(200);
    expect(await settings()).toMatchObject({
      ownProvider: { current: "mollie", choices: ["mollie"] },
      academyInvoices: true,
      invoicePayment: { available: false },
    });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toEqual({
      checkout: true,
      invoice: null,
      klarna: null,
    });
    // Its seller data are asked for its invoices, without self-billing: the marketplace is off.
    expect((await call(owner, "GET", "/v1/admin/marketplace/seller")).json()).toMatchObject({
      required: ["legal_name", "address", "country"],
      selfBilling: { needed: false },
    });

    // A purchase: on its account with its token and profile, no platform fee.
    const checkout = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(checkout.json().checkoutUrl).toMatch(/^https:\/\/www\.mollie\.test\/checkout\/tr_/);
    const created = fake.created.at(-1)!;
    expect(created.token).toBe("access_own1");
    expect(created.body).toMatchObject({
      amount: { currency: "EUR", value: "49.00" },
      profileId: "pfl_seller",
      testmode: true,
    });
    expect(created.body.applicationFee).toBeUndefined();
    const [order] = await ctx.services.sql<
      {
        id: string;
        molliePaymentId: string;
        stripeAccount: string;
        saleModel: string | null;
        mollieOrganization: string;
        commissionCents: number | null;
      }[]
    >`
      select id, mollie_payment_id, stripe_account, sale_model, mollie_organization, commission_cents from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({
      stripeAccount: "organisation",
      saleModel: null,
      mollieOrganization: "org_own1",
      commissionCents: null,
    });

    // Paid: access, Academy's invoice in its name, nothing in any marketplace balance.
    Object.assign(fake.payments.get(order!.molliePaymentId)!, {
      status: "paid",
      paidAt: new Date().toISOString(),
      countryCode: "NL",
    });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toBe("paid");
    const [invoice] = await ctx.services.sql<
      { seller: string; number: string; grossCents: number }[]
    >`select seller, number, gross_cents from marketplace_invoices where order_id = ${order!.id}`;
    expect(invoice).toMatchObject({ seller: "organisation", grossCents: 4900, number: expect.stringMatching(/^INV-/) });
    expect(await ctx.services.sql`select 1 from marketplace_entries where order_id = ${order!.id}`).toHaveLength(0);
    expect((await call(buyer, "GET", `/v1/courses/${course.id}/access`)).json()).toMatchObject({ access: true });

    // Refunded in full at Mollie: the course goes again.
    Object.assign(fake.payments.get(order!.molliePaymentId)!, { amountRefunded: { currency: "EUR", value: "49.00" } });
    expect((await webhook(order!.id, order!.molliePaymentId)).json().outcome).toContain("refunded");
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("refunded");

    // Klarna: only once the organisation says it is on at Mollie; then with the payer's address.
    const payer = {
      givenName: "Kim",
      familyName: "Koper",
      line1: "Keizersgracht 9",
      postalCode: "1015 CJ",
      city: "Amsterdam",
      country: "NL",
    };
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).json().error,
    ).toBe("klarna_unavailable");
    expect(
      ((await call(owner, "PUT", "/v1/admin/marketplace/mollie/own", { klarna: true })).json() as MollieAccountView)
        .ownKlarna,
    ).toBe(true);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: true });
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).statusCode,
    ).toBe(200);
    expect(fake.created.at(-1)!.body).toMatchObject({
      method: "klarna",
      billingAddress: { givenName: "Kim", country: "NL" },
    });

    // Disconnected: back to Stripe, which isn't connected, so no online payment until it chooses again.
    expect((await call(owner, "DELETE", "/v1/admin/marketplace/mollie")).statusCode).toBe(200);
    expect((await settings()).ownProvider).toEqual({ current: "stripe", choices: [] });
    expect((await call(buyer, "GET", "/v1/payments/options")).json()).toMatchObject({ checkout: false, klarna: null });
  });
});
