// Mangopay in the marketplace: the platform's account, resale and agency sales, refunds, chargebacks, wires and
// Klarna. The double and the account opening are in marketplace-mangopay-fixtures.ts.
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MarketplacePayouts,
  type AuthResponse,
  type MangopayAccountView,
  type MarketplaceStatementView,
} from "@academy/contracts";
import { mangopayKeyHint } from "../src/payments/mangopay.js";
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
import { mangopayServer, openAccountWith, payouts, type Obj } from "./marketplace-mangopay-fixtures.js";

/** Mangopay in the marketplace (ADR 0205): the platform's account, organisations' accounts, buyers' wallets, runs. */
const CLIENT = "academy-test";
const KEY = "mangopay-api-key-1234567890";
const IP = "198.51.100.93";
let ctx: TestContext,
  mangopay: Server,
  n = 0;

/** The double: every object by id, and what Academy asked it to create. */
const fake = {
  objects: new Map<string, Obj>(),
  created: [] as { path: string; body: Obj }[],
  refunds: new Map<string, Obj[]>(),
  disputes: new Map<string, Obj[]>(),
  failWire: false,
};
const add = (prefix: string, o: Obj) => {
  const id = `${prefix}_${++n}`;
  fake.objects.set(id, { Id: id, ...o });
  return fake.objects.get(id)!;
};
const createdOf = (path: string) => fake.created.filter((c) => c.path === path);

function fakeMangopay(): Server {
  return mangopayServer({ fake, add, nextId: () => n + 1, CLIENT, KEY });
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

/** Mangopay's webhook: a GET with the event type and the object's id. */
const hook = (event: string, id: string) =>
  ctx.app.inject({
    method: "GET",
    url: `/v1/payments/mangopay/webhook?EventType=${event}&RessourceId=${id}&Date=1767225600`,
  });

async function shop(priceCents = 4900) {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Mangopay course");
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

/** The organisation opens its account at Mangopay and goes through every step; Mangopay's side is played by the double. */
async function openAccount(owner: AuthResponse) {
  return openAccountWith({ ctx, call, hook, createdOf, fake }, owner);
}

const orderOf = async (courseId: string, userId: string) => {
  const [o] = await ctx.services.sql<
    {
      id: string;
      payinId: string;
      payerId: string;
      walletId: string;
      status: string;
      paymentProvider: string;
      saleModel: string;
    }[]
  >`
    select id, mangopay_payin_id as payin_id, mangopay_payer_id as payer_id, mangopay_wallet_id as wallet_id, status, payment_provider, sale_model
    from orders where course_id = ${courseId} and user_id = ${userId}`;
  return o!;
};
const pay = async (o: { payinId: string }) => {
  Object.assign(fake.objects.get(o.payinId)!, { Status: "SUCCEEDED", ExecutionDate: Math.floor(Date.now() / 1000) });
  return (await hook("PAYIN_NORMAL_SUCCEEDED", o.payinId)).json().outcome as string;
};
const runFor = async (tenantId: string) => {
  const run = await prepare("mangopay");
  const prepared = run.payouts.find((p) => p.tenantId === tenantId);
  return { prepared, released: (await releaseByJob(run.id)).payouts.find((p) => p.tenantId === tenantId)! };
};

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
/** Releases a provider's run through the platform job the admin console asks for (ADR 0262), and returns the run. */
async function releaseByJob(runId: string) {
  const job = await runPlatformJob(ctx, platformJobRunner(ctx), "payout_run_release", { runId });
  expect(job.status, job.errorDetail ?? "").toBe("done");
  return (await payoutRuns(ctx.services.sql)).find((r) => r.id === runId)!;
}

beforeAll(async () => {
  mangopay = fakeMangopay();
  await new Promise<void>((r) => mangopay.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    mangopayApiUrl: `http://127.0.0.1:${(mangopay.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  // No Stripe or Mollie here: the marketplace sells through Mangopay only.
  await ctx.services.sql`delete from platform_stripe`;
  await ctx.services.sql`delete from platform_mollie`;
  await ctx.services.sql`delete from platform_mangopay`;
  await ctx.services.platformStripe.refresh();
  await ctx.services.platformMollie.refresh();
  await ctx.services.platformMangopay.refresh();
  await saveTaxRates([{ country: "*", kind: "*", rateBps: 2400 }]);
  // The platform's Mangopay account as the admin console keeps it: the key sealed (Platform → Finanzen → Mangopay).
  await ctx.services.sql`
    insert into platform_mangopay (id, client_id, api_key, key_hint, sandbox, hook_email, hooks)
    values (true, ${CLIENT}, ${ctx.services.kms.sealSecret(KEY)}, ${mangopayKeyHint(KEY)}, true, 'tech@platform.test', ${ctx.services.sql.json({})})`;
  // The portal reads it again every minute; here at once.
  await ctx.services.platformMangopay.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_mangopay`;
  await setMarketplace(ctx, { enabled: false });
  await ctx.services.sql`update platform_marketplace set providers = '{stripe,manual}', invoicing = 'stripe'`;
  await ctx?.close();
  mangopay?.close();
});

describe("the platform's Mangopay account", () => {
  it("is read from what the admin console sealed, and refuses webhooks with nonsense in them", async () => {
    const [row] = await ctx.services.sql<{ apiKey: Buffer }[]>`select api_key from platform_mangopay`;
    expect(row!.apiKey.toString("utf8")).not.toContain(KEY);
    expect(await ctx.services.platformMangopay.refresh()).toMatchObject({
      clientId: CLIENT,
      apiKey: KEY,
      sandbox: true,
    });
    // Webhooks with nonsense in them are refused before anything is read.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/payments/mangopay/webhook?EventType=x;drop&RessourceId=1" }))
        .statusCode,
    ).toBe(400);
    expect((await hook("PAYIN_NORMAL_SUCCEEDED", "wt_notours")).json().outcome).toBe("unknown order");
  });
});

describe("selling through Mangopay (ADR 0205)", () => {
  it("resale: the buyer pays into their wallet; the run moves share and fees, wires the organisation, and pays a failed wire again", async () => {
    await savePayouts({ ...payouts(["mangopay", "manual"]), invoicing: "stripe" });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    // Without Academy invoicing Mangopay takes no marketplace payments (it calculates no tax).
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    await savePayouts(payouts(["mangopay", "manual"]));

    const res = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.json())).toContain("https://pay.mangopay.test/");
    const order = await orderOf(course.id, buyer.user.id);
    expect(order).toMatchObject({ paymentProvider: "mangopay", saleModel: "resale", status: "pending" });
    expect(createdOf("sca/users/natural").at(-1)!.body).toMatchObject({
      UserCategory: "PAYER",
      Email: buyer.user.email,
    });
    expect(createdOf("payins/card/web").at(-1)!.body).toMatchObject({
      AuthorId: order.payerId,
      CreditedWalletId: order.walletId,
      DebitedFunds: { Currency: "EUR", Amount: 4900 },
      Fees: { Amount: 0 },
      Tag: `academy-order:${order.id}`,
    });
    // Not verified yet: the organisation isn't named as beneficiary.
    expect(createdOf("payins/card/web").at(-1)!.body.FlowDescriptor).toBeUndefined();

    // Paid: read back, booked once however often Mangopay calls.
    expect(await pay(order)).toBe("paid");
    await hook("PAYIN_NORMAL_SUCCEEDED", order.payinId);
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries).toEqual([
      expect.objectContaining({
        kind: "sale",
        grossCents: 4900,
        taxCents: 948,
        commissionCents: 445,
        shareCents: 3507,
      }),
    ]);

    // The organisation chose Mangopay: withheld until its account can be paid out.
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, payout_provider) values (${owner.user.tenantId}, 'mangopay')
      on conflict (tenant_id) do update set payout_provider = 'mangopay'`;
    const withheld = await prepare("mangopay");
    expect(withheld.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({
      status: "withheld",
      withheld: ["mangopay_account"],
    });
    await cancel(withheld.id);

    const account = await openAccount(owner);
    // A second purchase now names the verified organisation as the payment's beneficiary.
    const buyer2 = await addUser(ctx.app, owner, "student");
    await call(buyer2, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    expect(createdOf("payins/card/web").at(-1)!.body.FlowDescriptor).toEqual({
      Beneficiaries: [{ UserId: account.userId }],
    });
    // That one's card page ran out.
    const second = await orderOf(course.id, buyer2.user.id);
    Object.assign(fake.objects.get(second.payinId)!, { Status: "FAILED", ResultCode: "101109" });
    expect((await hook("PAYIN_NORMAL_FAILED", second.payinId)).json().outcome).toBe("expired");

    const { prepared, released } = await runFor(owner.user.tenantId);
    expect(prepared).toMatchObject({ status: "prepared", amountCents: 3507 });
    expect(released).toMatchObject({ status: "paid", amountCents: 3507 });
    // The order's money left the buyer's wallet: the share to the organisation, tax and commission as the platform's fees.
    expect(createdOf("transfers").at(-1)!.body).toMatchObject({
      AuthorId: order.payerId,
      DebitedWalletId: order.walletId,
      CreditedWalletId: account.walletId,
      DebitedFunds: { Amount: 4900 },
      Fees: { Amount: 4900 - 3507 },
    });
    const wire = createdOf("payouts/bankwire").at(-1)!.body;
    expect(wire).toMatchObject({
      AuthorId: account.userId,
      DebitedWalletId: account.walletId,
      RecipientId: account.recipientId,
      DebitedFunds: { Amount: 3507 },
    });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(0);

    // The bank wire failed later: booked back, and the next run wires what is still in the organisation's wallet, without moving it again.
    const wireId = [...fake.objects.values()].filter((o) => String(o.Id).startsWith("po_")).at(-1)!.Id;
    fake.objects.get(wireId)!.Status = "FAILED";
    expect((await hook("PAYOUT_NORMAL_FAILED", wireId)).json().outcome).toBe("failed");
    await hook("PAYOUT_NORMAL_FAILED", wireId);
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(3507);
    const transfers = createdOf("transfers").length;
    const again = await runFor(owner.user.tenantId);
    expect(again.released).toMatchObject({ status: "paid", amountCents: 3507 });
    expect(createdOf("transfers")).toHaveLength(transfers);
    expect(createdOf("payouts/bankwire").at(-1)!.body.DebitedFunds).toMatchObject({ Amount: 3507 });
  });

  it("agency: payments wait for the verified organisation; a refund before the payout leaves less to move; a lost chargeback is settled from the buyer's wallet", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, payout_provider) values (${owner.user.tenantId}, 'mangopay')
      on conflict (tenant_id) do update set payout_provider = 'mangopay'`;
    // Not verified: as seller, the organisation can't take payments through Mangopay yet.
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    const account = await openAccount(owner);
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    expect(order.saleModel).toBe("agency");
    await pay(order);
    // As seller the organisation owes the tax: its share is the gross price less the commission, and the platform's fees are the commission only.
    const sale = (
      (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView
    ).entries.find((e) => e.kind === "sale")!;
    expect(sale).toMatchObject({ grossCents: 4900, shareCents: 4900 - sale.commissionCents });

    // A partial refund in Mangopay's dashboard, before the payout.
    const refund = add("refund", {
      InitialTransactionId: order.payinId,
      Status: "SUCCEEDED",
      DebitedFunds: { Currency: "EUR", Amount: 1450 },
      Nature: "REFUND",
    });
    fake.refunds.set(order.payinId, [refund]);
    expect((await hook("PAYIN_REFUND_SUCCEEDED", refund.Id)).json().outcome).toBe("paid, partial refund");
    await hook("PAYIN_REFUND_SUCCEEDED", refund.Id);
    const st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.filter((e) => e.kind === "refund")).toHaveLength(1);
    const share = st.entries.reduce((s, e) => s + e.shareCents, 0);

    const { released } = await runFor(owner.user.tenantId);
    expect(released).toMatchObject({ status: "paid", amountCents: share });
    expect(createdOf("transfers").at(-1)!.body).toMatchObject({
      DebitedWalletId: order.walletId,
      CreditedWalletId: account.walletId,
      DebitedFunds: { Amount: 4900 - 1450 },
      Fees: { Amount: 4900 - 1450 - share },
    });

    // A chargeback on a second purchase: the order waits while it is open; lost, it is made good from the buyer's wallet.
    const buyer2 = await addUser(ctx.app, owner, "student");
    await call(buyer2, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const second = await orderOf(course.id, buyer2.user.id);
    await pay(second);
    const dispute = add("dispute", {
      InitialTransactionId: second.payinId,
      DisputedFunds: { Currency: "EUR", Amount: 4900 },
      Status: "PENDING_CLIENT_ACTION",
      ResultCode: "",
      DisputeType: "CONTESTABLE",
      RepudiationId: "repud_1",
    });
    fake.disputes.set(second.payinId, [dispute]);
    expect((await hook("DISPUTE_CREATED", dispute.Id)).json().outcome).toBe("chargeback: organisation");
    const run = await prepare("mangopay");
    // Sale and chargeback cancel out: nothing to pay this organisation.
    expect(run.payouts.find((p) => p.tenantId === owner.user.tenantId)).toBeUndefined();
    await cancel(run.id);
    Object.assign(dispute, { Status: "CLOSED", ResultCode: "LOST" });
    expect((await hook("DISPUTE_CLOSED", dispute.Id)).json().outcome).toBe("chargeback: lost, settled");
    await hook("DISPUTE_CLOSED", dispute.Id);
    expect(createdOf("repudiations/{id}/settlementtransfer")).toHaveLength(1);
    expect(createdOf("repudiations/{id}/settlementtransfer")[0]!.body).toMatchObject({
      AuthorId: second.payerId,
      DebitedFunds: { Amount: 4900 },
    });

    // Forgetting the account in Academy stops sales through Mangopay.
    const off = (await call(owner, "DELETE", "/v1/admin/marketplace/mangopay")).json() as MangopayAccountView;
    expect(off).toMatchObject({ connected: false, next: "connect" });
    const buyer3 = await addUser(ctx.app, owner, "student");
    expect(
      (
        await call(buyer3, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
  });

  it("refuses a wire Mangopay rejects at once and keeps the moved money for the next run", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop(2900);
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, payout_provider) values (${owner.user.tenantId}, 'mangopay')
      on conflict (tenant_id) do update set payout_provider = 'mangopay'`;
    await openAccount(owner);
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    await pay(await orderOf(course.id, buyer.user.id));
    fake.failWire = true;
    const first = await runFor(owner.user.tenantId);
    fake.failWire = false;
    expect(first.released).toMatchObject({ status: "failed", failedReason: expect.stringContaining("refused") });
    const transfers = createdOf("transfers").length;
    const second = await runFor(owner.user.tenantId);
    expect(second.released).toMatchObject({ status: "paid", amountCents: first.prepared!.amountCents });
    expect(createdOf("transfers")).toHaveLength(transfers);
  });

  it("Klarna: only where the host turned it on for Mangopay; the payer's name and address go to Klarna's pay-in and onto the invoice", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { course, buyer } = await shop(3900);
    const payer = {
      givenName: "Kim",
      familyName: "Käufer",
      line1: "Lindenweg 3",
      postalCode: "10117",
      city: "Berlin",
      country: "de",
    };
    // Off: no Klarna among the options, and a Klarna checkout is refused before anything is opened.
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toBeNull();
    const payins = createdOf("payins/payment-methods/klarna").length;
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
          waiver: true,
          waiverAcknowledged: true,
          klarna: payer,
        })
      ).json().error,
    ).toBe("klarna_unavailable");
    expect(await ctx.services.sql`select 1 from orders where course_id = ${course.id}`).toHaveLength(0);

    await savePayouts({ ...payouts(["mangopay", "manual"]), klarna: ["mangopay"] });
    // Mangopay needs the payer from Academy: the web app asks for the address.
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: true });
    const res = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
      klarna: payer,
    });
    expect(res.json().checkoutUrl).toContain("https://klarna.mangopay.test/");
    expect(createdOf("payins/payment-methods/klarna")).toHaveLength(payins + 1);
    const order = await orderOf(course.id, buyer.user.id);
    expect(createdOf("payins/payment-methods/klarna").at(-1)!.body).toMatchObject({
      AuthorId: order.payerId,
      CreditedWalletId: order.walletId,
      DebitedFunds: { Currency: "EUR", Amount: 3900 },
      Fees: { Amount: 0 },
      Reference: order.id,
      Email: buyer.user.email,
      Country: "DE",
      Tag: `academy-order:${order.id}`,
      Billing: {
        FirstName: "Kim",
        LastName: "Käufer",
        Address: { AddressLine1: "Lindenweg 3", City: "Berlin", PostalCode: "10117", Country: "DE" },
      },
      LineItems: [{ Name: "Mangopay course", Quantity: 1, UnitAmount: 3900, TaxAmount: 0 }],
    });
    // Paid like a card pay-in; the buyer's invoice carries the name and address Klarna was given.
    expect(await pay(order)).toBe("paid");
    const [inv] = await ctx.services.sql<{ buyerName: string; buyerAddress: string; buyerCountry: string }[]>`
      select buyer_name, buyer_address, buyer_country from marketplace_invoices where order_id = ${order.id}`;
    expect(inv).toEqual({ buyerName: "Kim Käufer", buyerAddress: "Lindenweg 3\n10117 Berlin", buyerCountry: "DE" });
    await savePayouts(payouts(["mangopay", "manual"]));
  });
});
