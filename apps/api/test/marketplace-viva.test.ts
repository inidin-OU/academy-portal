// Viva.com in the marketplace: the platform's accounts, a resale with its run, refunds and chargebacks, and a payout
// refused for a low balance. Agency sales and Klarna are in marketplace-viva-agency.test.ts.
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
import { rawNumber, vivaKeyHint } from "../src/payments/viva.js";
import { prepareRun, type RunProvider } from "./prepare-run.js";
import { sweepDisputes } from "../src/payments/marketplace-viva.js";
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
  n = 0;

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
const runFor = async (tenantId: string) => {
  const run = await prepare("viva");
  const prepared = run.payouts.find((p) => p.tenantId === tenantId);
  return { prepared, released: (await releaseByJob(run.id)).payouts.find((p) => p.tenantId === tenantId)! };
};
const sweep = async () =>
  sweepDisputes(ctx.services.sql, (await ctx.services.platformViva.refresh())!, { warn: () => undefined });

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
/** Releases a provider's run through the platform job the admin console asks for (ADR 0262), and returns the run. */
async function releaseByJob(runId: string) {
  const job = await runPlatformJob(ctx, platformJobRunner(ctx), "payout_run_release", { runId });
  expect(job.status, job.errorDetail ?? "").toBe("done");
  return (await payoutRuns(ctx.services.sql)).find((r) => r.id === runId)!;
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

describe("the platform's Viva accounts", () => {
  it("keeps a 16-digit order code's digits", () => {
    expect(rawNumber(`{"orderCode":7568594363572609}`, "orderCode")).toBe("7568594363572609");
    expect(rawNumber(`{"OrderCode": 1234}`, "orderCode")).toBe("1234");
  });

  it("reads the accounts the admin console sealed, and answers Viva's address check", async () => {
    const [row] = await ctx.services.sql<{ clientSecret: Buffer }[]>`select client_secret from platform_viva`;
    expect(row!.clientSecret.toString("utf8")).not.toContain(MARKET.clientSecret);
    expect(ctx.config.viva).toMatchObject({ live: false, marketplace: { ...MARKET, sourceCode: "Academy" }, isv: ISV });
    // Viva checks each address with a GET for the account's key.
    expect((await ctx.app.inject({ method: "GET", url: "/v1/payments/viva/webhook" })).json()).toEqual({
      Key: "MARKET-KEY",
    });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/payments/viva/isv-webhook" })).json()).toEqual({
      Key: "ISV-KEY",
    });
    // A webhook naming a transaction Viva doesn't know books nothing.
    expect((await webhook(1796, { TransactionId: randomUUID(), OrderCode: 1 })).statusCode).toBe(200);
  });
});

describe("selling through Viva (ADR 0205)", () => {
  it("resale: a payment order on the platform's account, read back before it is booked; the run transfers the share; refunds and chargebacks", async () => {
    await savePayouts({ ...payouts(["viva", "manual"]), invoicing: "stripe" });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    await savePayouts(payouts(["viva", "manual"]));

    const res = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    const order = await orderOf(course.id, buyer.user.id);
    expect(order).toMatchObject({ saleModel: "resale", status: "pending" });
    expect(order.orderCode).toMatch(/^\d{16}$/);
    expect(JSON.stringify(res.json())).toContain(`/web/checkout?ref=${order.orderCode}`);
    const sent = fake.created.filter((c) => c.path === "/checkout/v2/orders").at(-1)!;
    expect(sent).toMatchObject({
      auth: "Bearer tok-market",
      body: {
        amount: 4900,
        currencyCode: "978",
        merchantTrns: order.id,
        sourceCode: "Academy",
        customer: { email: buyer.user.email },
      },
    });
    // Without Klarna turned on for Viva the order has no Klarna lines, so Smart Checkout doesn't offer it.
    expect(sent.body.klarnaOrderOptions).toBeUndefined();

    // A webhook alone books nothing: the transaction is read back, and only a finished one for the full amount pays the order, once.
    const short = randomUUID();
    fake.transactions.set(short, { orderCode: order.orderCode, amount: "10.00", statusId: "F", merchantId: null });
    await webhook(1796, { TransactionId: short });
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("pending");
    const tx = pay(order.orderCode, 4900);
    // Back from Viva's page: read back at once, then sent on to the course.
    const back = await ctx.app.inject({
      method: "GET",
      url: `/v1/payments/viva/return?t=${tx}&s=${order.orderCode}&lang=en-GB`,
    });
    expect(back.statusCode).toBe(303);
    expect(back.headers.location).toContain(`checkout=success&order=${order.id}`);
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("paid");
    await webhook(1796, { TransactionId: tx });
    let st = await statement(owner);
    expect(st.entries).toEqual([
      expect.objectContaining({
        kind: "sale",
        grossCents: 4900,
        taxCents: 948,
        commissionCents: 445,
        shareCents: 3507,
      }),
    ]);

    // Withheld until the organisation's connected account is verified.
    await chooseViva(owner.user.tenantId);
    const withheld = await prepare("viva");
    expect(withheld.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({
      status: "withheld",
      withheld: ["viva_account"],
    });
    await cancel(withheld.id);

    expect((await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding")).json().error).toBe("viva_seller_data");
    await call(owner, "PUT", "/v1/admin/marketplace/seller", {
      legalName: "Seller B.V.",
      addressLine1: "Keizersgracht 2",
      postalCode: "1015",
      city: "Amsterdam",
      country: "NL",
      iban: "NL91ABNA0417164300",
    });
    const { url } = (await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding")).json() as { url: string };
    expect(url).toContain("https://app.vivawallet.com/register/invite/");
    const created = fake.created.filter((c) => c.path === "/platforms/v1/accounts").at(-1)!.body;
    expect(created).toMatchObject({
      email: owner.user.email,
      returnUrl: "https://academy.example.com/admin/sales?viva=back#payments",
      branding: { partnerName: "Academy Market" },
      legalName: "Seller B.V.",
      address: { city: "Amsterdam", countryCode: "NL" },
      payouts: { interval: 1, bankAccount: { iban: "NL91ABNA0417164300", beneficiaryName: "Seller B.V." } },
    });
    // A second visit gets the same invitation, not a second account.
    const accounts = fake.accounts.size;
    expect((await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding")).json().url).toBe(url);
    expect(fake.accounts.size).toBe(accounts);
    let view = (await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView;
    expect(view).toMatchObject({
      connected: true,
      kind: "marketplace",
      ready: false,
      demo: true,
      status: { verified: false },
    });
    // Viva verified it: its webhook makes Academy read the account again.
    const accountId = view.accountId!;
    Object.assign(fake.accounts.get(accountId)!, { verified: true, acquiringEnabled: true });
    await webhook(8194, { Verified: true, ConnectedAccountId: accountId });
    view = (await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView;
    expect(view).toMatchObject({ ready: true, status: { verified: true, acquiringEnabled: true } });

    const { released } = await runFor(owner.user.tenantId);
    expect(released).toMatchObject({ status: "paid", amountCents: 3507 });
    expect(fake.transfers.at(-1)).toMatchObject({ amount: 3507, connectedAccountId: accountId });
    st = await statement(owner);
    expect(st.balance.totalCents).toBe(0);

    // A partial refund made in Viva's Self Care, reported twice: booked once.
    const refund = randomUUID();
    fake.transactions.set(refund, { orderCode: order.orderCode, amount: "-14.50", statusId: "F", merchantId: null });
    await webhook(1797, { TransactionId: refund, ParentId: tx, Amount: -14.5 });
    await webhook(1797, { TransactionId: refund, ParentId: tx, Amount: -14.5 });
    st = await statement(owner);
    expect(st.entries.filter((e) => e.kind === "refund")).toEqual([expect.objectContaining({ grossCents: -1450 })]);

    // A chargeback shows only in the transaction's state: the sweep books it, and its reversal once won.
    fake.transactions.get(tx)!.statusId = "MI";
    await sweep();
    await sweep();
    st = await statement(owner);
    const dispute = st.entries.filter((e) => e.kind === "dispute");
    expect(dispute).toHaveLength(1);
    fake.transactions.get(tx)!.statusId = "MW";
    await sweep();
    st = await statement(owner);
    expect(st.entries.find((e) => e.kind === "dispute_won")!.shareCents).toBe(-dispute[0]!.shareCents);
  });

  it("fails a payout Viva refuses for a low balance, and pays it with the next run", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    await savePayouts(payouts(["viva", "manual"]));
    const { owner, course, buyer } = await shop(2900);
    await chooseViva(owner.user.tenantId);
    await call(owner, "PUT", "/v1/admin/marketplace/seller", { legalName: "Low B.V.", country: "NL" });
    await call(owner, "POST", "/v1/admin/marketplace/viva/onboarding");
    const accountId = ((await call(owner, "GET", "/v1/admin/marketplace/viva")).json() as VivaAccountView).accountId!;
    Object.assign(fake.accounts.get(accountId)!, { verified: true, acquiringEnabled: true });
    await webhook(8193, { ConnectedAccountId: accountId });
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    await webhook(1796, { TransactionId: pay(order.orderCode, 2900) });
    fake.lowBalance = true;
    const first = await runFor(owner.user.tenantId);
    fake.lowBalance = false;
    expect(first.released).toMatchObject({
      status: "failed",
      failedReason: expect.stringContaining("balance is too low"),
    });
    expect((await statement(owner)).balance.totalCents).toBe(first.prepared!.amountCents);
    const again = await runFor(owner.user.tenantId);
    expect(again.released).toMatchObject({ status: "paid", amountCents: first.prepared!.amountCents });
  });
});
