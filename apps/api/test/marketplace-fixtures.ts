// The marketplace tests' shared fixtures (ADR 0200, 0205): the platform's Stripe keys, a Stripe double with
// Connect, and what the admin console writes for the marketplace. marketplace*.test.ts are one topic in four
// files (each builds its own app); each file calls marketplaceFixtures() for its own Stripe double and state.
import { createServer, type Server } from "node:http";
import { expect } from "vitest";
import { MarketplacePayouts, type AuthResponse } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import { keyHintOf } from "../src/payments/platform-stripe.js";
import { prepareRun, type RunProvider } from "./prepare-run.js";
import { release } from "../src/payments/marketplace-payout-io.js";
import { addUser, bearer, draftCourse, publishOrganisation, signup, type TestContext, payoutRuns } from "./helpers.js";

/** The platform's Stripe account and the marketplace (ADR 0200), and its payout settings (ADR 0205). */
export const PLATFORM_KEY = "sk_test_platformkey123";
/** The platform's Stripe webhook secret, sealed into the database by connectStripe(). */
export const PLATFORM_WH = "whsec_platformsecret123";
/** An organisation's own Stripe webhook secret. */
export const ORG_WH = "whsec_orgsecret1234567";
/** The address the tests' requests come from. */
export const IP = "198.51.100.91";

/**
 * One test file's marketplace fixtures, fresh for the file: the Stripe double's state, the double itself
 * (fakeStripe(), listened to in the file's beforeAll), the console's writes and the shop. `ctx` gives the
 * file's test app once its beforeAll made it; `tag` keeps each file's Checkout Session and event ids apart
 * (orders.checkout_session_id is unique, and a worker's files share one database).
 */
export function marketplaceFixtures(ctx: () => TestContext, tag = "mp") {
  let n = 0;
  const sessions: { key: string; form: URLSearchParams; account?: string }[] = [];
  /** Stripe Connect in the double: accounts made, their state, transfers sent. */
  const connect = {
    accounts: [] as { id: string; body: Record<string, any>; version: string }[],
    links: [] as Record<string, any>[],
    active: false,
    transfers: [] as URLSearchParams[],
    failTransfers: false,
    reversals: [] as { transfer: string; form: URLSearchParams }[],
  };
  /** The platform's fees of charges (agency) and what was returned of them. */
  const appFees = new Map<string, { amount: number; amount_refunded: number }>();
  const feeRefunds: { fee: string; amount: string; key: string }[] = [];
  /** Paid Checkout Sessions by payment intent, as Stripe lists them back. */
  const paidSessions = new Map<string, Record<string, unknown>>();

  /** A Stripe double: accounts by key, Checkout Sessions, no webhook endpoints. */
  function fakeStripe(): Server {
    return createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const json = (status: number, data: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(data));
        };
        const key = (req.headers.authorization ?? "").replace(/^Bearer /, "");
        const url = req.url!.split("?")[0]!;
        if (key.includes("bad")) return json(401, { error: { message: "Invalid API Key" } });
        if (url === "/v1/account")
          return json(200, {
            id: key === PLATFORM_KEY ? "acct_platform" : "acct_org",
            settings: { dashboard: { display_name: key === PLATFORM_KEY ? "Platform Ltd" : "Org Ltd" } },
          });
        if (url === "/v1/webhook_endpoints") return json(200, { data: [] });
        if (url === "/v2/core/accounts" && req.method === "POST") {
          const id = `acct_conn_${connect.accounts.length + 1}`;
          connect.accounts.push({ id, body: JSON.parse(body), version: String(req.headers["stripe-version"]) });
          return json(200, { id, object: "v2.core.account" });
        }
        if (url === "/v2/core/account_links" && req.method === "POST") {
          connect.links.push(JSON.parse(body));
          return json(200, { url: `https://connect.stripe.test/setup/${JSON.parse(body).account}/${++n}` });
        }
        if (url.startsWith("/v2/core/accounts/") && req.method === "GET") {
          const st = connect.active ? "active" : "restricted";
          return json(200, {
            id: url.split("/").pop(),
            dashboard: "express",
            configuration: {
              merchant: {
                capabilities: { card_payments: { status: st }, stripe_balance: { payouts: { status: st } } },
              },
              recipient: { capabilities: { stripe_balance: { stripe_transfers: { status: st } } } },
            },
            requirements: { entries: connect.active ? [] : [{ description: "external_account" }] },
          });
        }
        if (/^\/v1\/accounts\/[^/]+\/login_links$/.test(url))
          return json(200, { url: "https://connect.stripe.test/express/login" });
        if (/^\/v1\/application_fees\/[^/]+$/.test(url) && req.method === "GET") {
          const fee = appFees.get(url.split("/").pop()!);
          return fee
            ? json(200, { id: url.split("/").pop(), ...fee })
            : json(404, { error: { message: "No such application fee" } });
        }
        if (/^\/v1\/application_fees\/[^/]+\/refunds$/.test(url) && req.method === "POST") {
          const id = url.split("/")[3]!;
          const amount = new URLSearchParams(body).get("amount")!;
          feeRefunds.push({ fee: id, amount, key: String(req.headers["idempotency-key"] ?? "") });
          appFees.get(id)!.amount_refunded += Number(amount);
          return json(200, { id: `fr_${feeRefunds.length}` });
        }
        if (/^\/v1\/charges\/[^/]+$/.test(url) && req.method === "GET")
          return json(200, { id: url.split("/").pop(), transfer: `tr_of_${url.split("/").pop()}` });
        if (/^\/v1\/transfers\/[^/]+\/reversals$/.test(url) && req.method === "POST") {
          connect.reversals.push({ transfer: url.split("/")[3]!, form: new URLSearchParams(body) });
          return json(200, { id: `trr_${connect.reversals.length}` });
        }
        if (url === "/v1/transfers" && req.method === "POST") {
          if (connect.failTransfers)
            return json(400, { error: { message: "Insufficient funds in your Stripe balance" } });
          connect.transfers.push(new URLSearchParams(body));
          return json(200, { id: `tr_${connect.transfers.length}` });
        }
        if (url === "/v1/checkout/sessions" && req.method === "POST") {
          sessions.push({
            key,
            form: new URLSearchParams(body),
            ...(req.headers["stripe-account"] ? { account: String(req.headers["stripe-account"]) } : {}),
          });
          return json(200, { id: `cs_${tag}_${++n}`, url: `https://checkout.stripe.test/pay/cs_${tag}_${n}` });
        }
        if (url === "/v1/checkout/sessions" && req.method === "GET") {
          const s = paidSessions.get(new URL(req.url!, "http://stripe.test").searchParams.get("payment_intent") ?? "");
          return json(200, { data: s ? [s] : [] });
        }
        json(404, { error: { message: "not in the double" } });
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
  async function saveTaxRates(rates: { country: string; kind: string; rateBps: number; note?: string }[]) {
    await ctx().services.sql.begin(async (tx) => {
      await tx`delete from marketplace_tax_rates`;
      for (const r of rates)
        await tx`insert into marketplace_tax_rates (country, kind, rate_bps, note) values (${r.country}, ${r.kind}, ${r.rateBps}, ${r.note ?? null})`;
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
  /** Releases a manual or Stripe run with the portal's release(), as the console's automatic release asks the portal to; by hand the console releases these itself. */
  async function releaseNow(runId: string) {
    await release({ sql: ctx().services.sql, config: ctx().config }, runId, null);
    return (await payoutRuns(ctx().services.sql)).find((r) => r.id === runId)!;
  }
  /** The platform's Stripe account as the admin console keeps it (Platform → Finanzen → Stripe): the keys sealed. */
  async function connectStripe(o: { automaticTax?: boolean; invoices?: boolean } = {}) {
    const { sql, kms } = ctx().services;
    await sql`
      insert into platform_stripe (id, secret_key, webhook_secret, key_hint, account_id, account_name, livemode, automatic_tax, invoices)
      values (true, ${kms.sealSecret(PLATFORM_KEY)}, ${kms.sealSecret(PLATFORM_WH)}, ${keyHintOf(PLATFORM_KEY)}, 'acct_platform', 'Platform Ltd', false, ${o.automaticTax ?? false}, ${o.invoices ?? false})
      on conflict (id) do update set secret_key = excluded.secret_key, webhook_secret = excluded.webhook_secret, key_hint = excluded.key_hint, account_id = excluded.account_id,
        account_name = excluded.account_name, livemode = excluded.livemode, automatic_tax = excluded.automatic_tax, invoices = excluded.invoices, updated_at = now()`;
    // The portal reads it again every minute; here at once.
    await ctx().services.platformStripe.refresh();
  }
  /** The Connect webhook's signing secret (ADR 0205), sealed by the admin console; null forgets it. */
  async function saveConnectSecret(secret: string | null) {
    await ctx().services
      .sql`update platform_stripe set connect_webhook_secret = ${secret ? ctx().services.kms.sealSecret(secret) : null}, updated_at = now()`;
    await ctx().services.platformStripe.refresh();
  }
  /** An exception for one organisation as the admin console saves it (ADR 0200): null keeps the platform's default for that way. */
  async function saveException(
    tenantId: string,
    e: {
      allowOwn?: boolean | null;
      allowMarketplace?: boolean | null;
      saleModel?: "agency" | "resale" | null;
      providers?: string[] | null;
      commissionBps?: number | null;
      commissionFixedCents?: number | null;
      note?: string;
    },
  ) {
    await ctx().services.sql`
      insert into organisation_payments (tenant_id, allow_own, allow_marketplace, sale_model, providers, commission_bps, commission_fixed_cents, exception_note, exception_at)
      values (${tenantId}, ${e.allowOwn ?? null}, ${e.allowMarketplace ?? null}, ${e.saleModel ?? null}, ${e.providers ?? null}::text[], ${e.commissionBps ?? null},
              ${e.commissionFixedCents ?? null}, ${e.note || null}, now())
      on conflict (tenant_id) do update set allow_own = excluded.allow_own, allow_marketplace = excluded.allow_marketplace, sale_model = excluded.sale_model,
        providers = excluded.providers, commission_bps = excluded.commission_bps, commission_fixed_cents = excluded.commission_fixed_cents,
        exception_note = excluded.exception_note, exception_at = excluded.exception_at`;
  }
  /** Removes an organisation's exception as the admin console does: its terms go too. */
  const removeException = (tenantId: string) => ctx().services.sql`
    update organisation_payments set allow_own = null, allow_marketplace = null, sale_model = null, providers = null, commission_bps = null, commission_fixed_cents = null,
      exception_note = null, exception_by = null, exception_at = null where tenant_id = ${tenantId}`;

  function hook(type: string, object: Record<string, unknown>, secret: string, tenantId?: string) {
    const payload = JSON.stringify({ id: `evt_${tag}_${++n}`, type, data: { object } });
    return ctx().app.inject({
      method: "POST",
      url: `/v1/payments/stripe/webhook${tenantId ? `/${tenantId}` : ""}`,
      headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, secret) },
      payload,
    });
  }

  /** An organisation with a paid course its members buy. */
  async function shop() {
    const owner = await signup(ctx().app);
    await publishOrganisation(ctx().app, owner);
    const { course } = await draftCourse(ctx().app, owner.token, "Paid course");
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
    const buyer = await addUser(ctx().app, owner, "student");
    return { owner, course, buyer };
  }
  return {
    sessions,
    connect,
    appFees,
    feeRefunds,
    paidSessions,
    fakeStripe,
    call,
    savePayouts,
    saveMarketplace,
    saveTaxRates,
    prepare,
    cancel,
    releaseNow,
    connectStripe,
    saveConnectSecret,
    saveException,
    removeException,
    hook,
    shop,
  };
}
