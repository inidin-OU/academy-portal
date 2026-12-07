// Agency sales through Viva's ISV account and Klarna on Viva's Smart Checkout. One part of the marketplace-viva
// tests (see marketplace-viva.test.ts).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MarketplacePayouts,
  type AuthResponse,
  type MarketplaceStatementView,
  type VivaAccountView,
} from "@academy/contracts";
import { vivaKeyHint } from "../src/payments/viva.js";
import { prepareRun, type RunProvider } from "./prepare-run.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  setMarketplace,
  signup,
  type TestContext,
  payoutRuns,
} from "./helpers.js";

/** Viva.com in the marketplace (ADR 0205): the platform's accounts, connected accounts and ISV merchants, payment orders, read-back webhooks, transfers. */
const MARKET = {
  merchantId: "6b6a3c2e-6f0a-4b55-9a39-0f0d6e1f4c11",
  apiKey: "viva-api-key-123456",
  clientId: "market.client.apps.vivapayments.com",
  clientSecret: "market-secret-abcdef",
};
const ISV = {
  clientId: "isv.client.apps.vivapayments.com",
  clientSecret: "isv-secret-abcdef12",
  resellerId: "reseller-0042",
  resellerKey: "reseller-key-abcdef",
};
const IP = "198.51.100.95";
let ctx: TestContext,
  viva: Server,
  // Order codes are unique in orders: this part counts from 1000, apart from marketplace-viva.test.ts.
  n = 1000;

type Obj = Record<string, any>;
/** The double: connected accounts and merchants, payment orders, transactions, transfers, and what Academy sent. */
const fake = {
  accounts: new Map<string, Obj>(),
  orders: new Map<string, Obj>(),
  transactions: new Map<string, Obj>(),
  transfers: [] as Obj[],
  sources: [] as { auth: string; body: Obj }[],
  created: [] as { path: string; body: Obj; auth: string }[],
  lowBalance: false,
};
// Order codes are 16 digits, beyond JavaScript's safe integers.
const code = () => `75685943635${String(72600 + ++n).padStart(5, "0")}`;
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
      const url = new URL(req.url!, "http://viva");
      const path = url.pathname;
      const body = raw && req.headers["content-type"]?.includes("json") ? (JSON.parse(raw) as Obj) : {};
      if (req.method === "POST") fake.created.push({ path, body, auth });
      if (path === "/connect/token") {
        if (auth === basic(MARKET.clientId, MARKET.clientSecret))
          return json(200, { access_token: "tok-market", expires_in: 3600, token_type: "Bearer" });
        if (auth === basic(ISV.clientId, ISV.clientSecret))
          return json(200, { access_token: "tok-isv", expires_in: 3600, token_type: "Bearer" });
        return json(400, { error: "invalid_client" });
      }
      if (path === "/api/messages/config/token")
        return auth === basic(MARKET.merchantId, MARKET.apiKey)
          ? json(200, { Key: "MARKET-KEY" })
          : json(401, { Message: "Unauthorized." });
      if (path === "/api/sources") {
        fake.sources.push({ auth, body });
        return send(200, "");
      }
      const as = auth === "Bearer tok-market" ? "market" : auth === "Bearer tok-isv" ? "isv" : null;
      const isvPath = path.startsWith("/isv/") || path.startsWith("/checkout/v2/isv/");
      if (!as || (as === "isv") !== isvPath) return json(401, { Message: "Unauthorized." });
      let m: RegExpMatchArray | null;
      if (path === "/isv/v1/webhooks/token") return json(200, { key: "ISV-KEY" });
      if (path === "/platforms/v1/accounts" || path === "/isv/v1/accounts") {
        const a = {
          accountId: randomUUID(),
          email: body.email,
          verified: false,
          acquiringEnabled: false,
          merchantId: null as string | null,
          body,
        };
        fake.accounts.set(a.accountId, a);
        return json(200, {
          accountId: a.accountId,
          invitation: {
            email: body.email,
            redirectUrl: `https://app.vivawallet.com/register/invite/1/${a.accountId}`,
            created: "2026-11-06 08:00:00+00:00",
          },
        });
      }
      if ((m = path.match(/^\/(platforms|isv)\/v1\/accounts\/(.+)$/))) {
        const a = fake.accounts.get(m[2]!);
        return a
          ? json(200, {
              accountId: a.accountId,
              email: a.email,
              verified: a.verified,
              acquiringEnabled: a.acquiringEnabled,
              ...(m[1] === "isv" ? { merchantId: a.merchantId } : {}),
            })
          : json(404, { Message: "Not found" });
      }
      if (path === "/checkout/v2/orders" || path === "/checkout/v2/isv/orders") {
        const c = code();
        fake.orders.set(c, { ...body, merchantId: url.searchParams.get("merchantId") });
        // The order code as Viva sends it: a bare number.
        return send(200, `{"orderCode":${c}}`);
      }
      if ((m = path.match(/^\/checkout\/v2\/(?:isv\/)?transactions\/(.+)$/))) {
        const t = fake.transactions.get(m[1]!);
        if (!t || (t.merchantId ?? null) !== (url.searchParams.get("merchantId") ?? null))
          return json(404, ["Transaction Id does not exist."]);
        return send(
          200,
          `{"email":"buyer@example.com","amount":${t.amount},"orderCode":${t.orderCode},"statusId":"${t.statusId}","fullName":"Bea Buyer","cardCountryCode":"NL","currencyCode":"978"}`,
        );
      }
      if (path === "/platforms/v1/transfers") {
        if (fake.lowBalance) return json(452, { Message: "Insufficient Funds." });
        const t = { transferId: randomUUID(), executed: "2026-11-06 08:00:00+00:00", ...body };
        fake.transfers.push(t);
        return json(200, { transferId: t.transferId, executed: t.executed });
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

/** A webhook as Viva sends it: unsigned. */
const webhook = (eventTypeId: number, data: Obj, isv = false) =>
  ctx.app.inject({
    method: "POST",
    url: isv ? "/v1/payments/viva/isv-webhook" : "/v1/payments/viva/webhook",
    payload: { EventTypeId: eventTypeId, EventData: data, MessageId: randomUUID(), RetryCount: 0 },
  });

async function shop(priceCents = 4900) {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Viva course");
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
const chooseViva = (tenantId: string) => ctx.services
  .sql`insert into organisation_payments (tenant_id, payout_provider) values (${tenantId}, 'viva')
  on conflict (tenant_id) do update set payout_provider = 'viva'`;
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
  const [o] = await ctx.services.sql<
    { id: string; orderCode: string; status: string; saleModel: string; commissionCents: number | null }[]
  >`
    select id, viva_order_code as order_code, status, sale_model, commission_cents from orders where course_id = ${courseId} and user_id = ${userId}`;
  return o!;
};
/** The buyer pays on Viva's page: a finished transaction for the order. */
const pay = (orderCode: string, cents: number, merchantId: string | null = null) => {
  const id = randomUUID();
  fake.transactions.set(id, { orderCode, amount: (cents / 100).toFixed(2), statusId: "F", merchantId });
  return id;
};
const statement = async (owner: AuthResponse) =>
  (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;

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
  viva = fakeViva();
  await new Promise<void>((r) => viva.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    vivaApiUrl: `http://127.0.0.1:${(viva.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  // No other provider here: the marketplace sells through Viva only.
  for (const t of ["platform_stripe", "platform_mollie", "platform_mangopay", "platform_adyen", "platform_viva"])
    await ctx.services.sql.unsafe(`delete from ${t}`);
  await ctx.services.platformStripe.refresh();
  await ctx.services.platformMollie.refresh();
  await ctx.services.platformMangopay.refresh();
  await ctx.services.platformAdyen.refresh();
  await ctx.services.platformViva.refresh();
  await saveTaxRates([{ country: "*", kind: "*", rateBps: 2400 }]);
  // The platform's Viva accounts as the admin console keeps them: the secrets sealed (Platform → Finanzen → Viva).
  const seal = (v: string) => ctx.services.kms.sealSecret(v);
  await ctx.services.sql`
    insert into platform_viva (id, live, partner_name, logo_url, merchant_id, api_key, client_id, client_secret, source_code,
      isv_client_id, isv_client_secret, reseller_id, reseller_key, key_hint)
    values (true, false, 'Academy Market', 'https://academy.example.com/logo.png', ${MARKET.merchantId}, ${seal(MARKET.apiKey)}, ${MARKET.clientId}, ${seal(MARKET.clientSecret)}, 'Academy',
      ${ISV.clientId}, ${seal(ISV.clientSecret)}, ${ISV.resellerId}, ${seal(ISV.resellerKey)}, ${vivaKeyHint(MARKET.clientSecret)})`;
  // The portal reads it again every minute; here at once.
  await ctx.services.platformViva.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_viva`;
  await setMarketplace(ctx, { enabled: false });
  await ctx.services.sql`update platform_marketplace set providers = '{stripe,manual}', invoicing = 'stripe'`;
  await ctx?.close();
  viva?.close();
});

describe("selling through Viva (ADR 0205)", () => {
  it("agency: the organisation is a merchant of the ISV account and paid itself; the commission is the ISV fee; nothing to pay out", async () => {
    await savePayouts(payouts(["viva", "manual"]));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    await chooseViva(owner.user.tenantId);
    // No seller data needed: Viva's invitation asks for everything.
    const { url } = (await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding")).json() as { url: string };
    expect(url).toContain("https://app.vivawallet.com/register/invite/");
    expect(fake.created.filter((c) => c.path === "/isv/v1/accounts").at(-1)).toMatchObject({
      auth: "Bearer tok-isv",
      body: { email: owner.user.email, branding: { logoUrl: "https://academy.example.com/logo.png" } },
    });
    let view = (await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView;
    expect(view).toMatchObject({ kind: "isv", ready: false });
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");

    // Verified: Academy learns the merchant id and opens its payment source in the merchant's account.
    const merchantId = randomUUID();
    Object.assign(fake.accounts.get(view.accountId!)!, { verified: true, acquiringEnabled: true, merchantId });
    await webhook(8194, { Verified: true, ConnectedAccountId: view.accountId }, true);
    view = (await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView;
    expect(view).toMatchObject({ ready: true, status: { merchantId } });
    expect(fake.sources.at(-1)).toMatchObject({
      auth: basic(`${ISV.resellerId}:${merchantId}`, ISV.resellerKey),
      body: {
        sourceCode: "academy",
        isSecure: true,
        pathSuccess: expect.stringMatching(/\/v1\/payments\/viva\/return$/),
      },
    });

    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    // 10 % + 0.50 € of 49 €, fixed with the payment as Viva's ISV fee.
    expect(order).toMatchObject({ saleModel: "agency", commissionCents: 540 });
    const sent = fake.orders.get(order.orderCode)!;
    expect(sent).toMatchObject({ merchantId, amount: 4900, isvAmount: 540, sourceCode: "academy" });

    // The ISV webhook names the merchant; a transaction read for another merchant isn't the order's.
    const tx = pay(order.orderCode, 4900, merchantId);
    expect((await webhook(1796, { TransactionId: tx, MerchantId: randomUUID() }, true)).statusCode).toBe(200);
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("pending");
    await webhook(1796, { TransactionId: tx, MerchantId: merchantId }, true);
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("paid");
    let st = await statement(owner);
    // The organisation was paid itself: the share is settled at once.
    expect(st.entries.find((e) => e.kind === "sale")).toMatchObject({
      grossCents: 4900,
      commissionCents: 540,
      shareCents: 4360,
    });
    expect(st.balance.totalCents).toBe(0);

    // A full refund from the merchant's own account: booked, settled there too, the course taken away.
    const refund = randomUUID();
    fake.transactions.set(refund, { orderCode: order.orderCode, amount: "-49.00", statusId: "F", merchantId });
    await webhook(1797, { TransactionId: refund, ParentId: tx, MerchantId: merchantId }, true);
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("refunded");
    st = await statement(owner);
    expect(st.balance.totalCents).toBe(0);
    // Nothing is ever paid out by a run.
    const transfers = fake.transfers.length;
    const run = await prepare("viva");
    expect(run.payouts.find((p) => p.tenantId === owner.user.tenantId)).toBeUndefined();
    expect(fake.transfers).toHaveLength(transfers);
    await cancel(run.id);

    // The sale model changed to resale: the ISV account doesn't fit, and is forgotten before a new one is opened.
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    expect(((await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView).kindMismatch).toBe(
      true,
    );
    expect((await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding")).json().error).toBe("viva_kind");
    expect(((await call(owner, "DELETE", "/v1/admin/marketplace/viva")).json() as VivaAccountView).connected).toBe(
      false,
    );
  });

  it("Klarna: turned on for Viva, the payment order carries Klarna's lines; the buyer chooses it on Smart Checkout", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    await savePayouts({ ...payouts(["viva", "manual"]), klarna: ["viva"] });
    const { course, buyer } = await shop(1900);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: false });
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    const sent = fake.created.filter((c) => c.path === "/checkout/v2/orders").at(-1)!;
    expect(sent.body.klarnaOrderOptions).toEqual({
      billingAddress: { email: buyer.user.email },
      orderLines: [
        { name: "Viva course", type: "digital", reference: order.id, quantity: 1, unitPrice: 1900, totalAmount: 1900 },
      ],
    });
    await savePayouts(payouts(["viva", "manual"]));
  });
});
