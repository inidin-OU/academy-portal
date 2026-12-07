// Adyen for Platforms in the marketplace (ADR 0205): the platform's account, account holders, payment links,
// splits, transfers. The Adyen double and the console's writes are in marketplace-adyen-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AdyenAccountView, type MarketplaceStatementView } from "@academy/contracts";
import { adyenKeyHint, itemSignature } from "../src/payments/adyen.js";
import { addUser, createTestApp, setMarketplace, type TestContext } from "./helpers.js";
import { KEYS, HMAC, PLATFORM_HMAC, LIABLE, adyenFixtures } from "./marketplace-adyen-fixtures.js";

let ctx: TestContext, adyen: Server;
const {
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
} = adyenFixtures(() => ctx);

beforeAll(async () => {
  adyen = fakeAdyen();
  await new Promise<void>((r) => adyen.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    adyenApiUrl: `http://127.0.0.1:${(adyen.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.com",
  });
  // No other provider here: the marketplace sells through Adyen only.
  for (const t of ["platform_stripe", "platform_mollie", "platform_mangopay", "platform_adyen"])
    await ctx.services.sql.unsafe(`delete from ${t}`);
  await ctx.services.platformStripe.refresh();
  await ctx.services.platformMollie.refresh();
  await ctx.services.platformMangopay.refresh();
  await ctx.services.platformAdyen.refresh();
  await saveTaxRates([{ country: "*", kind: "*", rateBps: 2400 }]);
  // The platform's Adyen account as the admin console keeps it: every key sealed (Platform → Finanzen → Adyen).
  const seal = (v: string) => ctx.services.kms.sealSecret(v);
  await ctx.services.sql`
    insert into platform_adyen (id, live, live_prefix, merchant_account, balance_platform, liable_balance_account, checkout_key, platform_key, lem_key, hmac_key, platform_hmac_key, key_hint)
    values (true, false, null, 'AcademyMarket', 'AcademyPlatform', ${LIABLE}, ${seal(KEYS.checkout)}, ${seal(KEYS.platform)}, ${seal(KEYS.lem)}, ${seal(HMAC)}, ${seal(PLATFORM_HMAC)},
            ${adyenKeyHint(KEYS.checkout)})`;
  // The portal reads it again every minute; here at once.
  await ctx.services.platformAdyen.refresh();
}, 120000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_adyen`;
  await setMarketplace(ctx, { enabled: false });
  await ctx.services.sql`update platform_marketplace set providers = '{stripe,manual}', invoicing = 'stripe'`;
  await ctx?.close();
  adyen?.close();
});

describe("the platform's Adyen account", () => {
  it("signs standard webhooks as Adyen's documentation shows", () => {
    const item = {
      pspReference: "7914073381342284",
      originalReference: "",
      merchantAccountCode: "TestMerchant",
      merchantReference: "TestPayment-1407325143704",
      amount: { value: 1130, currency: "EUR" },
      eventCode: "AUTHORISATION",
      success: "true",
    };
    expect(itemSignature(item, HMAC)).toBe("coqCmt/IZ4E3CzPvMY8zTjQVL5hYJUiBRg8UU+iCWo0=");
  });

  it("reads the account the admin console sealed, and accepts only signed webhooks", async () => {
    const [row] = await ctx.services.sql<{ checkoutKey: Buffer }[]>`select checkout_key from platform_adyen`;
    expect(row!.checkoutKey.toString("utf8")).not.toContain(KEYS.checkout);
    expect(ctx.config.adyen).toMatchObject({
      live: false,
      merchantAccount: "AcademyMarket",
      liableBalanceAccount: LIABLE,
      checkoutKey: KEYS.checkout,
      hmacKey: HMAC,
      platformHmacKey: PLATFORM_HMAC,
    });
    // Unsigned or wrongly signed webhooks are refused before anything is read.
    expect(
      (await webhook({ eventCode: "AUTHORISATION", pspReference: "X1", merchantReference: "x" }, false)).statusCode,
    ).toBe(401);
    expect(
      (
        await platformWebhook(
          { type: "balancePlatform.transfer.updated", data: { id: "TR1", status: "booked" } },
          false,
        )
      ).statusCode,
    ).toBe(401);
    expect(
      (await webhook({ eventCode: "AUTHORISATION", pspReference: "X2", merchantReference: "not-an-order" })).body,
    ).toBe("[accepted]");
  });
});

describe("selling through Adyen (ADR 0205)", () => {
  it("resale: a payment link on the platform's account; the run transfers the share, pays it out, and pays a failed payout again", async () => {
    await savePayouts({ ...payouts(["adyen", "manual"]), invoicing: "stripe" });
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    const { owner, course, buyer } = await shop();
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    await savePayouts(payouts(["adyen", "manual"]));

    const res = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(JSON.stringify(res.json())).toContain("https://test.adyen.link/PL");
    const order = await orderOf(course.id, buyer.user.id);
    expect(order).toMatchObject({ saleModel: "resale", status: "pending" });
    const link = fake.created.filter((c) => c.path === "/checkout/v71/paymentLinks").at(-1)!;
    expect(link).toMatchObject({
      key: KEYS.checkout,
      idempotency: `order-${order.id}`,
      body: {
        merchantAccount: "AcademyMarket",
        reference: order.id,
        amount: { value: 4900, currency: "EUR" },
        metadata: { academy_order: order.id },
      },
    });
    expect(link.body.returnUrl).toContain(`order=${order.id}`);
    expect(link.body.splits).toBeUndefined();
    // Klarna not turned on for Adyen: hidden on the link.
    expect(link.body).toMatchObject({
      blockedPaymentMethods: ["klarna", "klarna_paynow", "klarna_account", "klarna_b2b"],
    });
    expect(link.body.lineItems).toBeUndefined();

    // A refused attempt leaves the order open; the authorisation pays it, once.
    expect((await authorise(order, "PSP-R0", 4900, "false")).statusCode).toBe(200);
    expect((await orderOf(course.id, buyer.user.id)).status).toBe("pending");
    await authorise(order, "PSP-R1");
    await authorise(order, "PSP-R1");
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

    await chooseAdyen(owner.user.tenantId);
    const withheld = await prepare("adyen");
    expect(withheld.payouts.find((p) => p.tenantId === owner.user.tenantId)).toMatchObject({
      status: "withheld",
      withheld: ["adyen_account"],
    });
    await cancel(withheld.id);

    const org = await onboard(owner);
    const { released } = await runFor(owner.user.tenantId);
    expect(released).toMatchObject({ status: "paid", amountCents: 3507 });
    expect(transfersOf("internal").at(-1)).toMatchObject({
      balanceAccountId: LIABLE,
      counterparty: { balanceAccountId: org.ba },
      amount: { value: 3507, currency: "EUR" },
    });
    const bank = transfersOf("bank").at(-1)!;
    expect(bank).toMatchObject({
      balanceAccountId: org.ba,
      counterparty: { transferInstrumentId: org.instrument },
      priority: "regular",
      amount: { value: 3507 },
    });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(0);

    // The bank returned the payout: booked back, and the next run pays it again without transferring the share a second time.
    expect(
      (
        await platformWebhook({
          type: "balancePlatform.transfer.updated",
          data: { id: bank.id, status: "returned", reason: "counterpartyAccountClosed" },
        })
      ).json().outcome,
    ).toBe("failed");
    await platformWebhook({
      type: "balancePlatform.transfer.updated",
      data: { id: bank.id, status: "returned", reason: "counterpartyAccountClosed" },
    });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(3507);
    const internal = transfersOf("internal").length;
    const again = await runFor(owner.user.tenantId);
    expect(again.released).toMatchObject({ status: "paid", amountCents: 3507 });
    expect(transfersOf("internal")).toHaveLength(internal);
    const second = transfersOf("bank").at(-1)!;
    expect(
      (
        await platformWebhook({ type: "balancePlatform.transfer.updated", data: { id: second.id, status: "booked" } })
      ).json().outcome,
    ).toBe("booked");
  });

  it("agency: the payment is split into the organisation's balance account with the commission for the platform; refunds and chargebacks are booked", async () => {
    await savePayouts(
      payouts(["adyen", "manual"], { commission: { bps: 1000, fixedCents: 50, providerFeesBy: "organisation" } }),
    );
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "agency" });
    const { owner, course, buyer } = await shop();
    await chooseAdyen(owner.user.tenantId);
    // Not verified yet: as seller, the organisation can't take payments through Adyen.
    const org0 = await onboard(owner, false);
    expect(
      (
        await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
    const caps = fake.holders.get(org0.holder)!.capabilities;
    const instrument = id("SE");
    Object.assign(caps, {
      receiveFromPlatformPayments: { requested: true, allowed: true, enabled: true, verificationStatus: "valid" },
      sendToTransferInstrument: {
        requested: true,
        allowed: true,
        enabled: true,
        verificationStatus: "valid",
        transferInstruments: [{ id: instrument, allowed: true, enabled: true, verificationStatus: "valid" }],
      },
    });
    await platformWebhook({
      type: "balancePlatform.accountHolder.updated",
      data: { accountHolder: { id: org0.holder } },
    });

    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    // 10 % + 0.50 € of 49 €, fixed with the payment.
    expect(order).toMatchObject({ saleModel: "agency", commissionCents: 540 });
    const link = fake.links.at(-1)!;
    expect(link.splits).toEqual([
      {
        type: "BalanceAccount",
        account: org0.ba,
        amount: { value: 4900 - 540, currency: "EUR" },
        reference: `${order.id}-share`,
        description: "Share",
      },
      {
        type: "Commission",
        amount: { value: 540, currency: "EUR" },
        reference: `${order.id}-commission`,
        description: "Commission",
      },
      { type: "PaymentFee", account: org0.ba, reference: `${order.id}-fees` },
    ]);
    expect(link.platformChargebackLogic).toEqual({
      behavior: "deductFromOneBalanceAccount",
      targetAccount: org0.ba,
      costAllocationAccount: org0.ba,
    });

    await authorise(order, "PSP-A1");
    let st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.find((e) => e.kind === "sale")).toMatchObject({ grossCents: 4900, commissionCents: 540 });

    // A partial refund in Adyen's Customer Area, reported twice: booked once.
    expect(
      (
        await webhook({
          eventCode: "REFUND",
          pspReference: "PSP-RF1",
          originalReference: "PSP-A1",
          merchantReference: "refund-1",
          amount: { value: 1450, currency: "EUR" },
        })
      ).body,
    ).toBe("[accepted]");
    await webhook({
      eventCode: "REFUND",
      pspReference: "PSP-RF1",
      originalReference: "PSP-A1",
      merchantReference: "refund-1",
      amount: { value: 1450, currency: "EUR" },
    });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.entries.filter((e) => e.kind === "refund")).toEqual([expect.objectContaining({ grossCents: -1450 })]);

    // A chargeback, then reversed.
    await webhook({
      eventCode: "CHARGEBACK",
      pspReference: "PSP-CB1",
      originalReference: "PSP-A1",
      amount: { value: 3450, currency: "EUR" },
    });
    await webhook({
      eventCode: "CHARGEBACK",
      pspReference: "PSP-CB1",
      originalReference: "PSP-A1",
      amount: { value: 3450, currency: "EUR" },
    });
    await webhook({
      eventCode: "CHARGEBACK_REVERSED",
      pspReference: "PSP-CB1",
      originalReference: "PSP-A1",
      amount: { value: 3450, currency: "EUR" },
    });
    st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    const dispute = st.entries.find((e) => e.kind === "dispute")!;
    expect(st.entries.find((e) => e.kind === "dispute_won")!.shareCents).toBe(-dispute.shareCents);

    // The share is in the organisation's balance account already: the run only pays it out.
    const internal = transfersOf("internal").length;
    const { prepared, released } = await runFor(owner.user.tenantId);
    expect(released).toMatchObject({ status: "paid", amountCents: prepared!.amountCents });
    expect(transfersOf("internal")).toHaveLength(internal);
    expect(transfersOf("bank").at(-1)).toMatchObject({
      balanceAccountId: org0.ba,
      counterparty: { transferInstrumentId: instrument },
      amount: { value: prepared!.amountCents },
    });

    // Forgetting the account in Academy stops sales through Adyen.
    expect(((await call(owner, "DELETE", "/v1/admin/marketplace/adyen")).json() as AdyenAccountView).connected).toBe(
      false,
    );
    const buyer2 = await addUser(ctx.app, owner, "student");
    expect(
      (
        await call(buyer2, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("payments_unavailable");
  });

  it("books back a payout Adyen refuses at once", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    await savePayouts(payouts(["adyen", "manual"]));
    const { owner, course, buyer } = await shop(2900);
    await chooseAdyen(owner.user.tenantId);
    await onboard(owner);
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    await authorise(await orderOf(course.id, buyer.user.id), "PSP-F1", 2900);
    fake.refuseTransfers = true;
    const first = await runFor(owner.user.tenantId);
    fake.refuseTransfers = false;
    expect(first.released).toMatchObject({
      status: "failed",
      failedReason: expect.stringContaining("notEnoughBalance"),
    });
    const st = (await call(owner, "GET", "/v1/admin/marketplace/statement")).json() as MarketplaceStatementView;
    expect(st.balance.totalCents).toBe(first.prepared!.amountCents);
  });

  it("Klarna: turned on for Adyen, the link carries the order's line and blocks nothing; the buyer chooses it on Adyen's page", async () => {
    await saveMarketplace({ enabled: true, allowOwn: false, allowMarketplace: true, saleModel: "resale" });
    await savePayouts({ ...payouts(["adyen", "manual"]), klarna: ["adyen"] });
    const { course, buyer } = await shop(1900);
    expect((await call(buyer, "GET", "/v1/payments/options")).json().klarna).toEqual({ address: false });
    // Adyen asks for the rest itself: Academy takes no address for it.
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
    await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true });
    const order = await orderOf(course.id, buyer.user.id);
    const link = fake.created.filter((c) => c.path === "/checkout/v71/paymentLinks").at(-1)!;
    expect(link.body).toMatchObject({
      reference: order.id,
      lineItems: [{ id: order.id, description: "Adyen course", quantity: 1, amountIncludingTax: 1900 }],
    });
    expect(link.body.blockedPaymentMethods).toBeUndefined();
    await savePayouts(payouts(["adyen", "manual"]));
  });
});
