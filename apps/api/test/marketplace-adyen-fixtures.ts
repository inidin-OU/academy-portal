// The Adyen marketplace tests' fixtures (ADR 0205): the platform's Adyen keys, an Adyen double (account holders,
// payment links, transfers) and what the admin console writes for the marketplace and its payout runs. Its own
// module to keep marketplace-adyen.test.ts small; adyenFixtures() gives the test file its own double and state.
import { createServer, type Server } from "node:http";
import { expect } from "vitest";
import { MarketplacePayouts, type AdyenAccountView, type AuthResponse } from "@academy/contracts";
import { bodySignature, itemSignature } from "../src/payments/adyen.js";
import { prepareRun, type RunProvider } from "./prepare-run.js";
import {
  addUser,
  bearer,
  draftCourse,
  platformJobRunner,
  publishOrganisation,
  runPlatformJob,
  signup,
  type TestContext,
  payoutRuns,
} from "./helpers.js";

/** The platform's Adyen API keys, sealed into the database by the test file's beforeAll. */
export const KEYS = {
  checkout: "AQE-checkout-key-1234567890abcdef",
  platform: "AQE-platform-key-1234567890abcdef",
  lem: "AQE-lem-key-1234567890abcdef",
};
/** The platform's webhook HMAC key. */
export const HMAC = "44782DEF547AAA06C910C43932B1EB0C71FC68D9D0C057550C48EC2ACF6BA056";
/** The HMAC key of the balance platform's webhooks. */
export const PLATFORM_HMAC = "0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF";
/** The platform's liable balance account. */
export const LIABLE = "BA00000000000000000000LIABLE";
/** The address the tests' requests come from. */
export const IP = "198.51.100.94";

type Obj = Record<string, any>;

/**
 * The test file's Adyen fixtures, fresh for the file: the double's state and ids, the double itself (fakeAdyen(),
 * listened to in the file's beforeAll), webhooks, the shop, onboarding, payout runs and the console's writes.
 * `ctx` gives the file's test app once its beforeAll made it.
 */
export function adyenFixtures(ctx: () => TestContext) {
  let n = 0;
  /** The double: account holders with their capabilities, payment links, transfers. */
  const fake = {
    holders: new Map<string, Obj>(),
    links: [] as Obj[],
    transfers: [] as Obj[],
    created: [] as { path: string; body: Obj; key: string; idempotency: string | undefined }[],
    refuseTransfers: false,
  };
  const id = (prefix: string) => `${prefix}${String(++n).padStart(22, "0")}`;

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
        const api = path.split("/")[1];
        const expected = api === "checkout" ? KEYS.checkout : api === "lem" ? KEYS.lem : KEYS.platform;
        if (key !== expected)
          return json(401, {
            status: 401,
            errorCode: "000",
            message: "HTTP Status Response - Unauthorized",
            errorType: "security",
          });
        if (req.method === "POST")
          fake.created.push({ path, body, key, idempotency: req.headers["idempotency-key"] as string | undefined });
        let m: RegExpMatchArray | null;
        if (path === "/checkout/v71/paymentMethods") return json(200, { paymentMethods: [{ type: "scheme" }] });
        if ((m = path.match(/^\/bcl\/v2\/balancePlatforms\/(.+)$/))) return json(200, { id: m[1], status: "active" });
        if (path === "/lem/v3/legalEntities") return json(200, { id: id("LE"), ...body });
        if ((m = path.match(/^\/lem\/v3\/legalEntities\/([^/]+)\/onboardingLinks$/)))
          return json(200, { url: `https://balanceplatform-test.adyen.com/onboarding/${m[1]}?t=${n}` });
        if (path.startsWith("/lem/v3/legalEntities/"))
          return json(404, { status: 404, errorCode: "30_016", message: "Legal entity not found" });
        if (path === "/bcl/v2/accountHolders") {
          const h = {
            id: id("AH"),
            status: "active",
            ...body,
            capabilities: {
              receiveFromPlatformPayments: {
                requested: true,
                allowed: false,
                enabled: true,
                verificationStatus: "pending",
              },
              sendToTransferInstrument: {
                requested: true,
                allowed: false,
                enabled: true,
                verificationStatus: "pending",
              },
            },
          };
          fake.holders.set(h.id, h);
          return json(200, h);
        }
        if ((m = path.match(/^\/bcl\/v2\/accountHolders\/(.+)$/)))
          return fake.holders.has(m[1]!) ? json(200, fake.holders.get(m[1]!)) : json(404, { status: 404 });
        if (path === "/bcl/v2/balanceAccounts") return json(200, { id: id("BA"), status: "active", ...body });
        if (path === "/checkout/v71/paymentLinks") {
          const link = { id: `PL${++n}`, url: `https://test.adyen.link/PL${n}`, status: "active", ...body };
          fake.links.push(link);
          return json(201, link);
        }
        if (path === "/btl/v4/transfers") {
          const t = {
            id: `TR${++n}`,
            status: fake.refuseTransfers ? "refused" : "received",
            reason: fake.refuseTransfers ? "notEnoughBalance" : "pending",
            ...body,
          };
          fake.transfers.push(t);
          return json(200, t);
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
    ctx().app.inject({
      method,
      url,
      remoteAddress: IP,
      ...(u ? { headers: bearer(u.token) } : {}),
      ...(payload ? { payload } : {}),
    });

  /** A standard webhook with one item, signed as Adyen signs it (or not). */
  function webhook(item: Obj, sign = true) {
    const full = {
      merchantAccountCode: "AcademyMarket",
      originalReference: "",
      success: "true",
      ...item,
      additionalData: { ...item.additionalData },
    };
    if (sign) full.additionalData.hmacSignature = itemSignature(full, HMAC);
    return ctx().app.inject({
      method: "POST",
      url: "/v1/payments/adyen/webhook",
      payload: { live: "false", notificationItems: [{ NotificationRequestItem: full }] },
    });
  }
  /** A balance platform webhook, signed over the raw body. */
  function platformWebhook(event: Obj, sign = true) {
    const raw = JSON.stringify({ environment: "test", ...event });
    return ctx().app.inject({
      method: "POST",
      url: "/v1/payments/adyen/platform-webhook",
      headers: {
        "content-type": "application/json",
        ...(sign ? { hmacsignature: bodySignature(raw, PLATFORM_HMAC), protocol: "HmacSHA256" } : {}),
      },
      payload: raw,
    });
  }

  async function shop(priceCents = 4900) {
    const owner = await signup(ctx().app);
    await publishOrganisation(ctx().app, owner);
    const { course } = await draftCourse(ctx().app, owner.token, "Adyen course");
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
    const buyer = await addUser(ctx().app, owner, "student");
    return { owner, course, buyer };
  }
  const chooseAdyen = (tenantId: string) => ctx().services
    .sql`insert into organisation_payments (tenant_id, payout_provider) values (${tenantId}, 'adyen')
    on conflict (tenant_id) do update set payout_provider = 'adyen'`;

  /** The organisation opens its account holder and passes Adyen's onboarding (played here by the double). */
  async function onboard(owner: AuthResponse, verified = true) {
    expect((await call(owner, "POST", "/v1/admin/marketplace/adyen/onboarding")).json().error).toBe(
      "adyen_seller_data",
    );
    await call(owner, "PUT", "/v1/admin/marketplace/seller", {
      legalName: "Seller B.V.",
      addressLine1: "Keizersgracht 2",
      postalCode: "1015",
      city: "Amsterdam",
      country: "NL",
      registrationNumber: "12345678",
    });
    const { url } = (await call(owner, "POST", "/v1/admin/marketplace/adyen/onboarding")).json() as { url: string };
    expect(url).toContain("https://balanceplatform-test.adyen.com/onboarding/LE");
    const le = fake.created.filter((c) => c.path === "/lem/v3/legalEntities").at(-1)!;
    expect(le).toMatchObject({
      key: KEYS.lem,
      body: {
        type: "organization",
        organization: {
          legalName: "Seller B.V.",
          registeredAddress: { country: "NL", city: "Amsterdam" },
          registrationNumber: "12345678",
        },
      },
    });
    expect(fake.created.filter((c) => c.path.endsWith("/onboardingLinks")).at(-1)!.body.redirectUrl).toBe(
      "https://academy.example.com/admin/sales?adyen=back#payments",
    );
    // A second visit gets a fresh link, not a second account holder.
    const holders = fake.holders.size;
    await call(owner, "POST", "/v1/admin/marketplace/adyen/onboarding");
    expect(fake.holders.size).toBe(holders);
    const [row] = await ctx().services.sql<{ holder: string; ba: string }[]>`
      select adyen_account_holder_id as holder, adyen_balance_account_id as ba from organisation_payments where tenant_id = ${owner.user.tenantId}`;
    let view = (await call(owner, "GET", "/v1/admin/marketplace/adyen")).json() as AdyenAccountView;
    expect(view).toMatchObject({
      connected: true,
      status: { payments: false, payouts: false, verification: "pending" },
    });
    if (!verified) return { holder: row!.holder, ba: row!.ba, instrument: null };
    // Verified at Adyen, with a bank account: the balance platform webhook says so.
    const instrument = id("SE");
    Object.assign(fake.holders.get(row!.holder)!.capabilities, {
      receiveFromPlatformPayments: { requested: true, allowed: true, enabled: true, verificationStatus: "valid" },
      sendToTransferInstrument: {
        requested: true,
        allowed: true,
        enabled: true,
        verificationStatus: "valid",
        transferInstruments: [
          { id: instrument, allowed: true, enabled: true, requested: true, verificationStatus: "valid" },
        ],
      },
    });
    expect(
      (
        await platformWebhook({
          type: "balancePlatform.accountHolder.updated",
          data: { accountHolder: { id: row!.holder } },
        })
      ).json().outcome,
    ).toBe("account refreshed");
    view = (await call(owner, "GET", "/v1/admin/marketplace/adyen")).json() as AdyenAccountView;
    expect(view).toMatchObject({ status: { payments: true, payouts: true, transferInstrumentId: instrument } });
    return { holder: row!.holder, ba: row!.ba, instrument };
  }

  const payouts = (providers: string[], over: Obj = {}) => ({
    providers,
    stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
    commission: { bps: 1000, fixedCents: 50, providerFeesBy: "platform" },
    holdDays: 0,
    interval: "monthly",
    minimumCents: 0,
    release: "approval",
    refundCommission: "proportional",
    disputeCostsBy: "organisation",
    claimDays: 60,
    statements: "organisation_invoices",
    sellerRequired: [],
    invoicing: "academy",
    issuer: { name: "Platform B.V.", address: "Keizersgracht 1, Amsterdam" },
    ...over,
  });
  const orderOf = async (courseId: string, userId: string) => {
    const [o] = await ctx().services.sql<
      { id: string; linkId: string; status: string; saleModel: string; commissionCents: number | null }[]
    >`
      select id, adyen_payment_link_id as link_id, status, sale_model, commission_cents from orders where course_id = ${courseId} and user_id = ${userId}`;
    return o!;
  };
  const authorise = (o: { id: string; linkId: string }, psp: string, amount = 4900, success = "true") =>
    webhook({
      eventCode: "AUTHORISATION",
      pspReference: psp,
      merchantReference: o.id,
      amount: { value: amount, currency: "EUR" },
      success,
      additionalData: { paymentLinkId: o.linkId },
    });
  const runFor = async (tenantId: string) => {
    const run = await prepare("adyen");
    const prepared = run.payouts.find((p) => p.tenantId === tenantId);
    return { prepared, released: (await releaseByJob(run.id)).payouts.find((p) => p.tenantId === tenantId)! };
  };
  const transfersOf = (category: string) => fake.transfers.filter((t) => t.category === category);

  // ── The admin console's side: it writes these rows itself, and asks the portal for releases by platform jobs ──
  /** The payout settings as the admin console saves them (ADR 0205): the platform_marketplace row. */
  async function savePayouts(input: Record<string, unknown>) {
    const p = MarketplacePayouts.parse(input);
    await ctx().services.sql`update platform_marketplace set providers = ${p.providers}::text[],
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
  }) => ctx().services.sql`
    update platform_marketplace set enabled_at = case when ${m.enabled}::boolean and not enabled then now() else enabled_at end,
      enabled = ${m.enabled}, allow_own = ${m.allowOwn}, allow_marketplace = ${m.allowMarketplace}, sale_model = coalesce(${m.saleModel ?? null}, sale_model), updated_at = now()`;
  /** The tax rates for Academy's own invoices, as the admin console saves them (ADR 0205). */
  async function saveTaxRates(rates: { country: string; kind: string; rateBps: number }[]) {
    await ctx().services.sql.begin(async (tx) => {
      await tx`delete from marketplace_tax_rates`;
      for (const r of rates)
        await tx`insert into marketplace_tax_rates (country, kind, rate_bps) values (${r.country}, ${r.kind}, ${r.rateBps})`;
    });
  }
  /** Prepares a payout run as the admin console does, and returns it as the runs view shows it. */
  async function prepare(provider: RunProvider) {
    const { runId } = await prepareRun(ctx().services.sql, null, provider);
    return (await payoutRuns(ctx().services.sql)).find((r) => r.id === runId)!;
  }
  /** Cancels a prepared run as the admin console does. */
  async function cancel(runId: string) {
    await ctx().services
      .sql`update marketplace_payout_runs set status = 'cancelled', cancelled_at = now() where id = ${runId} and status = 'prepared'`;
    await ctx().services.sql`update marketplace_payouts set status = 'cancelled' where run_id = ${runId}`;
  }
  /** Releases a provider's run through the platform job the admin console asks for (ADR 0262), and returns the run. */
  async function releaseByJob(runId: string) {
    const job = await runPlatformJob(ctx(), platformJobRunner(ctx()), "payout_run_release", { runId });
    expect(job.status, job.errorDetail ?? "").toBe("done");
    return (await payoutRuns(ctx().services.sql)).find((r) => r.id === runId)!;
  }
  return {
    fake,
    id,
    fakeAdyen,
    call,
    webhook,
    platformWebhook,
    shop,
    chooseAdyen,
    onboard,
    payouts,
    orderOf,
    authorise,
    runFor,
    transfersOf,
    savePayouts,
    saveMarketplace,
    saveTaxRates,
    prepare,
    cancel,
    releaseByJob,
  };
}
