// Stripe Connect in the marketplace (ADR 0205): payouts by transfer, the organisation as seller with the
// commission as fee, and disputes and claims. Its own file to keep marketplace.test.ts small; fixtures in
// marketplace-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type MarketplaceStatementView } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import type { ConnectedAccountView } from "@academy/contracts";
import { addUser, createTestApp, setMarketplace, type TestContext } from "./helpers.js";
import { PLATFORM_KEY, PLATFORM_WH, marketplaceFixtures } from "./marketplace-fixtures.js";

let ctx: TestContext,
  stripe: Server,
  n = 0;
const {
  sessions,
  connect,
  appFees,
  feeRefunds,
  paidSessions,
  fakeStripe,
  call,
  savePayouts,
  saveMarketplace,
  prepare,
  cancel,
  releaseNow,
  connectStripe,
  saveConnectSecret,
  hook,
  shop,
} = marketplaceFixtures(() => ctx, "mp-connect");

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  // No `stripe` here: the platform's account comes from the database, as on a server.
  ctx = await createTestApp({
    stripeApiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  await ctx.services.sql`delete from platform_stripe`;
  await ctx.services.platformStripe.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_stripe`;
  await setMarketplace(ctx, { enabled: false });
  await ctx?.close();
  stripe?.close();
});

describe("Stripe Connect for payouts (ADR 0205)", () => {
  it("connects the organisation's account through Stripe's onboarding and pays Stripe runs by transfer", async () => {
    await connectStripe();
    await ctx.services.sql`update marketplace_payout_runs set status = 'cancelled' where status = 'prepared'`;
    await savePayouts({
      providers: ["stripe"],
      stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
      commission: { bps: 0, fixedCents: 0, providerFeesBy: "platform" },
      holdDays: 0,
      interval: "monthly",
      minimumCents: 0,
      release: "approval",
      refundCommission: "proportional",
      disputeCostsBy: "organisation",
      claimDays: 90,
      statements: "organisation_invoices",
      sellerRequired: ["country"],
    });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();

    let v = (await call(owner, "GET", "/v1/admin/marketplace/stripe")).json() as ConnectedAccountView;
    expect(v).toMatchObject({
      allowed: true,
      platformReady: true,
      accountId: null,
      status: null,
      providers: ["stripe"],
    });
    expect(v.missingAtPlatform).toEqual([]);
    // A provider its terms name that the platform hasn't set up (no Mollie here): the portal says so
    // and offers a ticket instead of hiding it (PlatformNotSetUp). Providers its terms don't name stay hidden.
    await ctx.services.sql`
      insert into organisation_payments (tenant_id, providers) values (${owner.user.tenantId}, ${["stripe", "mollie"]})
      on conflict (tenant_id) do update set providers = excluded.providers`;
    expect((await call(owner, "GET", "/v1/admin/marketplace/stripe")).json().missingAtPlatform).toEqual(["mollie"]);
    await ctx.services.sql`update organisation_payments set providers = null where tenant_id = ${owner.user.tenantId}`;
    expect((await call(owner, "POST", "/v1/admin/marketplace/stripe/connect")).json().error).toBe(
      "seller_country_missing",
    );
    await call(owner, "PUT", "/v1/admin/marketplace/seller", { country: "EE", legalName: "Kursanbieter B OÜ" });
    const first = (await call(owner, "POST", "/v1/admin/marketplace/stripe/connect")).json() as { url: string };
    expect(first.url).toMatch(/^https:\/\/connect\.stripe\.test\/setup\/acct_conn_\d+\//);
    const made = connect.accounts.at(-1)!;
    // Accounts v2 with the host's choices; Express with Stripe bearing losses on Stripe's preview version.
    expect(made.body).toMatchObject({
      display_name: "Kursanbieter B OÜ",
      identity: { country: "ee" },
      dashboard: "express",
      defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      configuration: {
        merchant: { capabilities: { card_payments: { requested: true } } },
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
    });
    expect(made.version).toMatch(/preview$/);
    // Continuing makes no second account.
    await call(owner, "POST", "/v1/admin/marketplace/stripe/connect");
    expect(connect.accounts.filter((a) => a.body.metadata.academy_tenant === owner.user.tenantId)).toHaveLength(1);

    // The refresh address Stripe sends an expired link to: the portal's sales page, signed in (ADR 0337);
    // no address outside the portal makes a link into the organisation's Stripe account.
    const [row] = await ctx.services.sql<
      { account: string }[]
    >`select stripe_connected_account as account from organisation_payments where tenant_id = ${owner.user.tenantId}`;
    expect(row!.account).toBe(made.id);
    expect(connect.links.at(-1)!.use_case.account_onboarding.refresh_url).toBe(
      `${ctx.config.webUrl}/admin/sales?stripe=refresh#payments`,
    );
    const gone = await ctx.app.inject({
      method: "GET",
      url: `/v1/payments/stripe/onboarding/${owner.user.tenantId}?exp=${Math.floor(Date.now() / 1000) + 60}&sig=nope`,
    });
    expect(gone.statusCode).toBe(404);

    // Not ready yet: a Stripe run withholds it.
    v = (await call(owner, "GET", "/v1/admin/marketplace/stripe")).json() as ConnectedAccountView;
    expect(v.status).toMatchObject({ transfers: false, due: 1 });
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_conn_${order!.id}`,
        amount_total: 5900,
        total_details: { amount_tax: 900 },
      },
      PLATFORM_WH,
    );
    let r = await prepare("stripe");
    const mine = () => r.payouts.find((p) => p.tenantId === owner.user.tenantId)!;
    expect(r.provider).toBe("stripe");
    expect(mine()).toMatchObject({ status: "withheld", withheld: ["stripe_account"], amountCents: 5000 });
    await cancel(r.id);

    // Ready: released, the payout goes out as a transfer and counts as paid.
    connect.active = true;
    v = (await call(owner, "GET", "/v1/admin/marketplace/stripe")).json() as ConnectedAccountView;
    expect(v.status).toMatchObject({ charges: true, transfers: true, payouts: true, due: 0 });
    expect(
      ((await call(owner, "POST", "/v1/admin/marketplace/stripe/dashboard")).json() as { url: string }).url,
    ).toContain("express/login");
    r = await prepare("stripe");
    expect(mine()).toMatchObject({ status: "prepared", amountCents: 5000 });
    r = await releaseNow(r.id);
    expect(mine()).toMatchObject({ status: "paid" });
    const tr = connect.transfers.at(-1)!;
    expect(Object.fromEntries(tr)).toMatchObject({
      amount: "5000",
      currency: "eur",
      destination: made.id,
      transfer_group: mine().statementNumber,
    });
    const [ref] = await ctx.services.sql<
      { ref: string }[]
    >`select provider_transfer_id as ref from marketplace_payouts where id = ${mine().id}`;
    expect(ref!.ref).toMatch(/^tr_/);
    expect(
      ((await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView).balance
        .totalCents,
    ).toBe(0);

    // A transfer Stripe refuses is booked back for the next run.
    await ctx.services
      .sql`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency) values (${owner.user.tenantId}, 'adjustment', ${`test-conn:${owner.user.tenantId}`}, 700, 'eur')`;
    connect.failTransfers = true;
    r = await releaseNow((await prepare("stripe")).id);
    expect(mine()).toMatchObject({ status: "failed", failedReason: expect.stringContaining("Insufficient funds") });
    expect(
      ((await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView).balance
        .availableCents,
    ).toBe(700);
    connect.failTransfers = false;
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});

describe("the organisation as seller through Stripe Connect (ADR 0205)", () => {
  const CONNECT_WH = "whsec_connectsecret12345";
  const connectHook = (type: string, object: Record<string, unknown>, account: string) => {
    const payload = JSON.stringify({ id: `evt_cn_${++n}`, type, account, data: { object } });
    return ctx.app.inject({
      method: "POST",
      url: "/v1/payments/stripe/connect-webhook",
      headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, CONNECT_WH) },
      payload,
    });
  };
  const settings = (agencyCharge: "direct" | "destination") => ({
    providers: ["stripe"],
    stripe: { dashboard: "express", losses: "stripe", agencyCharge },
    commission: { bps: 1000, fixedCents: 0, providerFeesBy: "platform" },
    holdDays: 0,
    interval: "monthly",
    minimumCents: 0,
    release: "approval",
    refundCommission: "proportional",
    disputeCostsBy: "organisation",
    claimDays: 90,
    statements: "organisation_invoices",
    sellerRequired: [],
  });

  it("charges the organisation's account with the commission as fee, confirms through the Connect webhook, and books the sale as settled", async () => {
    await connectStripe();
    await saveConnectSecret(CONNECT_WH);
    await savePayouts(settings("direct"));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    const acct = `acct_seller_${owner.user.tenantId.slice(0, 8)}`;
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, stripe_connected_account, stripe_connected_status)
      values (${owner.user.tenantId}, ${acct}, ${ctx.services.sql.json({ charges: true, transfers: true, payouts: true, due: 0, dashboard: "express", checkedAt: new Date().toISOString() })})
      on conflict (tenant_id) do update set stripe_connected_account = excluded.stripe_connected_account, stripe_connected_status = excluded.stripe_connected_status`;

    // A direct charge: on the organisation's account, 10 % of 49 € as the platform's fee, no Stripe Tax of the platform.
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const direct = sessions.at(-1)!;
    expect(direct.account).toBe(acct);
    expect(direct.form.get("payment_intent_data[application_fee_amount]")).toBe("490");
    expect(direct.form.get("payment_intent_data[transfer_data][destination]")).toBeNull();
    expect(direct.form.get("automatic_tax[enabled]")).toBeNull();
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string; stripeAccount: string; stripeConnectedAccount: string }[]
    >`
      select id, checkout_session_id, stripe_account, stripe_connected_account from orders where course_id = ${course.id}`;
    expect(order).toMatchObject({ stripeAccount: "connected", stripeConnectedAccount: acct });

    // Only the Connect webhook confirms it, and only for that account.
    const paid = {
      id: order!.checkoutSessionId,
      payment_status: "paid",
      payment_intent: `pi_dir_${order!.id}`,
      amount_total: 4900,
      total_details: { amount_tax: 0 },
    };
    expect((await hook("checkout.session.completed", paid, PLATFORM_WH)).json().outcome).not.toBe("paid");
    expect((await connectHook("checkout.session.completed", paid, "acct_someone_else")).json().outcome).not.toBe(
      "paid",
    );
    expect((await connectHook("checkout.session.completed", paid, acct)).json().outcome).toBe("paid");
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    // Stripe paid the share straight to the organisation: shown, never owed.
    expect(st.entries.map((e) => [e.kind, e.shareCents])).toEqual(
      expect.arrayContaining([
        ["sale", 4410],
        ["payout", -4410],
      ]),
    );
    expect(st.balance).toMatchObject({ totalCents: 0, availableCents: 0, commissionCents: 490 });
    await ctx.services.sql`update marketplace_payout_runs set status = 'cancelled' where status = 'prepared'`;
    const run = await prepare("stripe");
    expect(run.payouts.find((p) => p.tenantId === owner.user.tenantId)).toBeUndefined();
    await cancel(run.id);

    // A refund on the organisation's account stays settled there; Academy returns the platform's fee with it (all fees), once.
    appFees.set("fee_dir", { amount: 490, amount_refunded: 0 });
    const refund = { id: "ch_dir", payment_intent: `pi_dir_${order!.id}`, amount: 4900, application_fee: "fee_dir" };
    await connectHook("charge.refunded", { ...refund, amount_refunded: 2450, refunded: false }, acct);
    await connectHook("charge.refunded", { ...refund, amount_refunded: 2450, refunded: false }, acct);
    await connectHook("charge.refunded", { ...refund, amount_refunded: 4900, refunded: true }, acct);
    expect(feeRefunds.filter((f) => f.fee === "fee_dir").map((f) => f.amount)).toEqual(["245", "245"]);
    expect(appFees.get("fee_dir")!.amount_refunded).toBe(490);
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(
      st.entries.filter((e) => e.kind === "refund").map((e) => [e.grossCents, e.commissionCents, e.shareCents]),
    ).toEqual(
      expect.arrayContaining([
        [-2450, -245, -2205],
        [-2450, -245, -2205],
      ]),
    );
    expect(st.balance.commissionCents).toBe(0);
    expect(st.balance.totalCents).toBe(0);
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("refunded");

    // A destination charge: on the platform's account for the organisation, its invoice in the organisation's name.
    await savePayouts(settings("destination"));
    const other = await addUser(ctx.app, owner, "student");
    await call(other, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const dest = sessions.at(-1)!;
    expect(dest.account).toBeUndefined();
    expect(dest.key).toBe(PLATFORM_KEY);
    expect(
      Object.fromEntries(
        [...dest.form].filter(([k]) => k.startsWith("payment_intent_data[") && !k.includes("metadata")),
      ),
    ).toEqual({
      "payment_intent_data[application_fee_amount]": "490",
      "payment_intent_data[on_behalf_of]": acct,
      "payment_intent_data[transfer_data][destination]": acct,
    });
    expect(dest.form.get("invoice_creation[invoice_data][issuer][account]")).toBe(acct);
    const [o2] = await ctx.services.sql<{ id: string; checkoutSessionId: string; stripeAccount: string }[]>`
      select id, checkout_session_id, stripe_account from orders where course_id = ${course.id} and user_id = ${other.user.id}`;
    expect(o2!.stripeAccount).toBe("platform");
    await hook(
      "checkout.session.completed",
      {
        id: o2!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: `pi_dst_${o2!.id}`,
        amount_total: 4900,
        total_details: { amount_tax: 0 },
      },
      PLATFORM_WH,
    );
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance).toMatchObject({ totalCents: 0, commissionCents: 490 });
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
    await saveConnectSecret(null);
  });
});

describe("disputes and claims (ADR 0205)", () => {
  const settings = (over: Record<string, unknown>) => ({
    providers: ["stripe", "manual"],
    stripe: { dashboard: "express", losses: "stripe", agencyCharge: "destination" },
    commission: { bps: 0, fixedCents: 0, providerFeesBy: "platform" },
    holdDays: 0,
    interval: "monthly",
    minimumCents: 0,
    release: "approval",
    refundCommission: "proportional",
    disputeCostsBy: "organisation",
    claimDays: 90,
    statements: "organisation_invoices",
    sellerRequired: [],
    ...over,
  });
  const dispute = (id: string, pi: string, status?: string) => ({
    id,
    object: "dispute",
    amount: 5900,
    charge: `ch_${id}`,
    payment_intent: pi,
    ...(status ? { status } : { balance_transactions: [{ amount: -5900, fee: 2000 }] }),
  });

  it("takes a disputed share and its fee from the organisation, and credits a won dispute", async () => {
    await connectStripe();
    await savePayouts(settings({}));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    const pi = `pi_dsp_${order!.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: pi,
        amount_total: 5900,
        total_details: { amount_tax: 900 },
      },
      PLATFORM_WH,
    );

    // The dispute takes the 50 € share and Stripe's 20 € fee: 20 € below zero.
    const d = `dp_${order!.id.slice(0, 8)}`;
    expect((await hook("charge.dispute.created", dispute(d, pi), PLATFORM_WH)).json().outcome).toBe(
      "dispute: organisation",
    );
    await hook("charge.dispute.created", dispute(d, pi), PLATFORM_WH);
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.filter((e) => e.kind === "dispute")).toEqual([
      expect.objectContaining({ grossCents: -5900, taxCents: -900, shareCents: -7000 }),
    ]);
    expect(st.balance.availableCents).toBe(-2000);

    // The platform's claim settled (the admin console books it as an adjustment).
    await ctx.services.sql`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency, note)
      values (${owner.user.tenantId}, 'adjustment', ${`claim:${owner.user.tenantId}:${Date.now()}`}, 2000, 'eur', 'Transfer of 12 Nov')`;
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.availableCents).toBe(0);

    // Won: what the dispute took comes back for the next run.
    expect((await hook("charge.dispute.closed", dispute(d, pi, "won"), PLATFORM_WH)).json().outcome).toBe(
      "dispute won",
    );
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.availableCents).toBe(7000);

    // Where the platform bears disputes, nothing is taken from the organisation.
    await savePayouts(settings({ disputeCostsBy: "platform" }));
    expect((await hook("charge.dispute.created", dispute(`${d}b`, pi), PLATFORM_WH)).json().outcome).toBe(
      "dispute: platform",
    );
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });

  it("books a dispute that comes before its payment's own event: the payment first, from its Checkout Session", async () => {
    await connectStripe();
    await savePayouts(settings({}));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    const pi = `pi_early_${order!.id}`;
    const paid = {
      id: order!.checkoutSessionId,
      payment_status: "paid",
      payment_intent: pi,
      amount_total: 5900,
      total_details: { amount_tax: 900 },
    };
    paidSessions.set(pi, paid);

    // Seen in Stripe's sandbox: the dispute's event a few milliseconds before the payment's.
    const d = `de_${order!.id.slice(0, 8)}`;
    expect((await hook("charge.dispute.created", dispute(d, pi), PLATFORM_WH)).json().outcome).toBe(
      "dispute: organisation",
    );
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from orders where id = ${order!.id}`)[0]!.status,
    ).toBe("paid");
    // The payment's own event afterwards books nothing twice.
    await hook("checkout.session.completed", paid, PLATFORM_WH);
    const st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.filter((e) => e.kind === "sale")).toHaveLength(1);
    expect(st.entries.filter((e) => e.kind === "dispute")).toEqual([
      expect.objectContaining({ grossCents: -5900, shareCents: -7000 }),
    ]);
    expect(st.balance.availableCents).toBe(-2000);

    // A payment no Checkout Session of Academy's took stays unknown.
    expect((await hook("charge.dispute.created", dispute(`${d}x`, "pi_not_ours"), PLATFORM_WH)).json().outcome).toBe(
      "unknown order",
    );
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });

  it("takes a destination charge's disputed share back from the organisation's transfer", async () => {
    await connectStripe();
    await savePayouts(settings({}));
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    const acct = `acct_dsp_${owner.user.tenantId.slice(0, 8)}`;
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, stripe_connected_account, stripe_connected_status)
      values (${owner.user.tenantId}, ${acct}, ${ctx.services.sql.json({ charges: true, transfers: true, payouts: true, due: 0, dashboard: "express", checkedAt: new Date().toISOString() })})
      on conflict (tenant_id) do update set stripe_connected_account = excluded.stripe_connected_account, stripe_connected_status = excluded.stripe_connected_status`;
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const [order] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where course_id = ${course.id}`;
    const pi = `pi_dst_${order!.id}`;
    await hook(
      "checkout.session.completed",
      {
        id: order!.checkoutSessionId,
        payment_status: "paid",
        payment_intent: pi,
        amount_total: 5900,
        total_details: { amount_tax: 900 },
      },
      PLATFORM_WH,
    );
    const d = `dq_${order!.id.slice(0, 8)}`;
    expect((await hook("charge.dispute.created", dispute(d, pi), PLATFORM_WH)).json().outcome).toBe("dispute: settled");
    expect(connect.reversals.at(-1)).toMatchObject({ transfer: `tr_of_ch_${d}` });
    // What was transferred (the gross price less the commission: the organisation owes the tax as seller) and the dispute fee.
    expect(connect.reversals.at(-1)!.form.get("amount")).toBe("7900");
    const st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.some((e) => e.kind === "dispute" && e.shareCents === -7900)).toBe(true);
    expect(st.balance.totalCents).toBe(0);
    await saveMarketplace({ enabled: false, allowOwn: true, allowMarketplace: true });
  });
});
