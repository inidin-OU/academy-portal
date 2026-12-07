import { createPublicPremiumTestApp } from "./public-fixtures.js";
// Premium for learners as a Stripe subscription (ADR 0087): its terms, trial, cancelling and resuming, the yearly
// plan, withdrawal, and the platform's vouchers (ADR 0222). The Stripe double and the console's writes are in
// premium-subscriptions-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AuthResponse, type PremiumView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { sweepPremium } from "../src/premium/subscriptions.js";
import { premiumUntil } from "../src/auth/premium.js";
import { platformVoucherFor } from "../src/payments/platform-vouchers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { type TestContext } from "./helpers.js";
import { SECRET, sessionOf, TERMS, premiumFixtures } from "./premium-subscriptions-fixtures.js";

let ctx: TestContext,
  stripe: Server,
  overrides: Partial<ReturnType<typeof loadConfig>>,
  member: AuthResponse & { accountId: string };
const { sessions, subs, schedules, refunds, coupons, fakeStripe, complete, call, hook, learner, setPremium, voucher } =
  premiumFixtures(() => ctx);

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  overrides = {
    webUrl: "https://academy.example.test",
    stripe: {
      secretKey: "sk_test_premium",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  };
  ctx = await createPublicPremiumTestApp(overrides);
  member = await learner();
}, 120000);
afterAll(async () => {
  await ctx?.close();
  stripe?.close();
});

describe("Premium as a subscription", () => {
  it("can't be bought until the platform publishes its terms", async () => {
    const v = (await call(member, "GET", "/v1/premium")).json() as PremiumView;
    expect(v).toMatchObject({
      eligible: true,
      available: false,
      active: false,
      trialAvailable: false,
      trialDays: 0,
      prices: expect.arrayContaining([{ interval: "month", amountCents: 0, currency: "eur" }]),
    });
    expect(
      (await call(member, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true })).json().error,
    ).toBe("premium_unavailable");
    await setPremium({ monthCents: 2000, yearCents: null, trialDays: 14, termsUrl: TERMS });
    expect(((await call(member, "GET", "/v1/premium")).json() as PremiumView).available).toBe(true);
    // No yearly price set: no yearly plan. The terms must be accepted.
    expect(
      (await call(member, "POST", "/v1/premium/checkout", { interval: "year", acceptTerms: true })).json().error,
    ).toBe("premium_unavailable");
    expect((await call(member, "POST", "/v1/premium/checkout", { interval: "month" })).statusCode).toBe(400);
  });

  it("starts with a trial, cancels at the end of the period, resumes, and ends when Stripe ends it", async () => {
    const r = await call(member, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true });
    expect(r.statusCode, r.body).toBe(200);
    const sid = sessionOf(r.json().url);
    const form = sessions.get(sid)!.form;
    expect(form).toMatchObject({
      mode: "subscription",
      "line_items[0][price_data][unit_amount]": "2000",
      "line_items[0][price_data][recurring][interval]": "month",
      submit_type: "subscribe",
      success_url: "https://academy.example.test/premium?checkout=done",
    });
    // The trial ends after the 14-day withdrawal period (end of the 15th day), and the pay button says what it costs.
    const trialEnd = Number(form["subscription_data[trial_end]"]) * 1000;
    expect(trialEnd - Date.now()).toBeGreaterThan(15 * 86400_000 - 3600_000);
    expect(trialEnd - Date.now()).toBeLessThan(17 * 86400_000);
    expect(form["custom_text[submit][message]"]).toContain("20,00");
    expect(form["custom_text[submit][message]"]).toContain("kostenpflichtig");
    // Asking again while that Checkout is open gives the same page.
    expect(
      (await call(member, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true })).json().url,
    ).toBe(r.json().url);
    expect(((await call(member, "GET", "/v1/premium")).json() as PremiumView).active).toBe(false);

    const subId = complete(sid);
    const h = await hook("checkout.session.completed", { id: sid, object: "checkout.session" });
    expect(h.json().outcome).toBe("premium reconciled");
    let v = (await call(member, "GET", "/v1/premium")).json() as PremiumView;
    expect(v).toMatchObject({
      active: true,
      source: "subscription",
      subscription: { status: "trialing", interval: "month", amountCents: 2000, cancelAtPeriodEnd: false },
    });
    expect(v.subscription!.trialEnd).not.toBeNull();
    expect(
      (await call(member, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true })).json().error,
    ).toBe("premium_subscribed");
    // The contract confirmation, once, with the terms and the ways out.
    const mails = ctx.services.mailer as MemoryMailer;
    const confirm = mails.sent.filter((m) => m.to === member.user.email && m.text.includes("/withdrawal"));
    expect(confirm).toHaveLength(1);
    expect(confirm[0]!.text).toContain("https://academy.example.test/premium-terms");
    expect(confirm[0]!.text).toContain("/cancel");
    // A week before the trial ends: a reminder, once.
    subs.get(subId)!.trial_end = subs.get(subId)!.current_period_end = Math.floor(Date.now() / 1000) + 5 * 86400;
    await call(member, "POST", "/v1/premium/sync");
    await call(member, "POST", "/v1/premium/sync");
    expect(mails.sent.filter((m) => m.to === member.user.email && m.subject.includes("Testphase"))).toHaveLength(1);

    v = (await call(member, "POST", "/v1/premium/cancel")).json();
    expect(v.subscription).toMatchObject({ cancelAtPeriodEnd: true });
    expect(subs.get(subId)!.cancel_at_period_end).toBe(true);
    expect(v.active).toBe(true);
    v = (await call(member, "POST", "/v1/premium/resume")).json();
    expect(v.subscription!.cancelAtPeriodEnd).toBe(false);
    expect((await call(member, "POST", "/v1/premium/portal")).json().url).toBe("https://billing.stripe.test/session");

    expect(await premiumUntil(ctx.services.sql, member.accountId)).toMatchObject({
      active: true,
      source: "subscription",
    });

    // Stripe ends it (trial cancelled, payment never made): free again, and no second trial.
    subs.get(subId)!.status = "canceled";
    expect((await hook("customer.subscription.deleted", { id: subId, object: "subscription" })).json().outcome).toBe(
      "premium reconciled",
    );
    v = (await call(member, "GET", "/v1/premium")).json();
    expect(v).toMatchObject({ active: false, trialAvailable: false, subscription: null });
    const again = await call(member, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true });
    expect(sessions.get(sessionOf(again.json().url))!.form["subscription_data[trial_end]"]).toBeUndefined();
  });

  it("ignores unsigned events and ends the subscription of a deleted account", async () => {
    expect((await hook("customer.subscription.deleted", { id: "sub_x" }, "whsec_wrong")).statusCode).toBe(400);
    const gone = await learner();
    const r = await call(gone, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true });
    const subId = complete(sessionOf(r.json().url));
    await call(gone, "POST", "/v1/premium/sync");
    expect(((await call(gone, "GET", "/v1/premium")).json() as PremiumView).active).toBe(true);
    await ctx.services.sql`delete from accounts where id = ${gone.accountId}`;
    await sweepPremium({ sql: ctx.services.sql, config: { ...loadConfig(), ...overrides } }, { error: () => {} });
    expect(subs.get(subId)!.status).toBe("canceled");
    const [row] = await ctx.services.sql<
      { status: string }[]
    >`select status from premium_subscriptions where subscription_id = ${subId}`;
    expect(row!.status).toBe("ended");
  });

  it("runs the yearly plan one year, then moves it to monthly at the price shown when it was bought", async () => {
    await setPremium({ monthCents: 2000, yearCents: 20000, trialDays: 14, termsUrl: TERMS });
    const y = await learner();
    const r = await call(y, "POST", "/v1/premium/checkout", { interval: "year", acceptTerms: true });
    expect(r.statusCode, r.body).toBe(200);
    const subId = complete(sessionOf(r.json().url));
    let v = (await call(y, "POST", "/v1/premium/sync")).json() as PremiumView;
    // During the trial nothing is planned yet.
    expect(v.subscription).toMatchObject({
      interval: "year",
      amountCents: 20000,
      thenMonthCents: 2000,
      status: "trialing",
    });
    expect(subs.get(subId)!.schedule).toBeNull();
    // Paid: the move to monthly after the first year is planned as a schedule.
    subs.get(subId)!.status = "active";
    v = (await call(y, "POST", "/v1/premium/sync")).json();
    const sched = subs.get(subId)!.schedule as string;
    expect(sched).toBeTruthy();
    const form = schedules.get(sched)!.form;
    expect(form).toMatchObject({
      end_behavior: "release",
      "phases[1][items][0][price_data][unit_amount]": "2000",
      "phases[1][items][0][price_data][recurring][interval]": "month",
      "phases[1][iterations]": "1",
    });
    expect(form["phases[0][items][0][price]"]).toBe(subs.get(subId)!.items.data[0].price.id);
    // Cancelling a planned plan releases the schedule first.
    v = (await call(y, "POST", "/v1/premium/cancel")).json();
    expect(schedules.get(sched)!.released).toBe(true);
    expect(v.subscription!.cancelAtPeriodEnd).toBe(true);
    // 30 to 45 days before the first year ends: a reminder with the monthly price after it.
    subs.get(subId)!.current_period_end = Math.floor(Date.now() / 1000) + 40 * 86400;
    await call(y, "POST", "/v1/premium/resume");
    const yearMail = (ctx.services.mailer as MemoryMailer).sent.filter(
      (m) => m.to === y.user.email && m.subject.includes("erstes Pro-Jahr") && m.text.includes("20,00"),
    );
    expect(yearMail.length).toBeGreaterThanOrEqual(1);
    // Taken back: planned again.
    v = (await call(y, "POST", "/v1/premium/resume")).json();
    expect(v.subscription!.cancelAtPeriodEnd).toBe(false);
    expect(subs.get(subId)!.schedule).not.toBe(sched);
    expect(subs.get(subId)!.schedule).toBeTruthy();
    // The year is over: Stripe moved it to the monthly price.
    Object.assign(subs.get(subId)!.items.data[0].price, { unit_amount: 2000, recurring: { interval: "month" } });
    subs.get(subId)!.schedule = null;
    v = (await call(y, "POST", "/v1/premium/sync")).json();
    expect(v.subscription).toMatchObject({
      interval: "month",
      amountCents: 2000,
      thenMonthCents: null,
      status: "active",
    });
  });

  it("cancels and withdraws signed in, with a confirmation by email (ADR 0281)", async () => {
    const mails = ctx.services.mailer as MemoryMailer;
    const c = await learner();
    const subId = complete(
      sessionOf((await call(c, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true })).json().url),
    );
    await call(c, "POST", "/v1/premium/sync");
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/contracts/terminate", payload: { kind: "cancel" } }))
        .statusCode,
    ).toBe(401);
    const res = await call(c, "POST", "/v1/contracts/terminate", { kind: "cancel" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ kind: "cancel", outcome: "cancelled", review: false });
    expect(res.json().effectiveAt).not.toBeNull();
    expect(subs.get(subId)!.cancel_at_period_end).toBe(true);
    expect(mails.last(c.user.email)?.subject).toContain("Pro");
    // Extraordinary: cancelled at the period's end too, and waits for the team.
    const extra = await call(c, "POST", "/v1/contracts/terminate", {
      kind: "cancel",
      extraordinary: true,
      reason: "Umzug",
    });
    expect(extra.json()).toMatchObject({ review: true });
    const open = await ctx.services
      .sql`select 1 from premium_terminations where email = ${c.user.email.toLowerCase()} and needs_review and handled_at is null`;
    expect(open).toHaveLength(1);

    // Withdrawing within 14 days: ended at once, and the paid month comes back.
    await setPremium({ monthCents: 2000, yearCents: 20000, trialDays: 0, termsUrl: TERMS });
    const w = await learner();
    const wSub = complete(
      sessionOf((await call(w, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true })).json().url),
    );
    await call(w, "POST", "/v1/premium/sync");
    const wd = await call(w, "POST", "/v1/contracts/terminate", { kind: "withdraw" });
    expect(wd.json()).toMatchObject({ outcome: "withdrawn", refundedCents: 2000, currency: "eur" });
    expect(subs.get(wSub)!.status).toBe("canceled");
    expect(refunds.at(-1)).toMatchObject({ payment_intent: subs.get(wSub)!.latest_invoice.payment_intent });
    expect(((await call(w, "GET", "/v1/premium")).json() as PremiumView).active).toBe(false);
    expect(mails.last(w.user.email)?.text).toContain("20");
    expect(mails.last(w.user.email)?.text).toContain("Academy Pro");
    // No Pro behind an account: received, nothing to end.
    const none = await learner();
    expect((await call(none, "POST", "/v1/contracts/terminate", { kind: "cancel" })).json().outcome).toBe("not_found");
    await setPremium({ monthCents: 2000, yearCents: 20000, trialDays: 14, termsUrl: TERMS });
  });
});

describe("the platform's vouchers (ADR 0222)", () => {
  it("hold their limit and once per customer when used at the same moment", async () => {
    await voucher({ code: "PRO-RACE", percentOff: 20, appliesTo: "premium", maxRedemptions: 1 });
    const buyers = await Promise.all([1, 2, 3].map(() => learner()));
    const tries = await Promise.all(
      buyers.map((b) =>
        call(b, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true, voucher: "PRO-RACE" }),
      ),
    );
    expect(tries.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(tries.filter((r) => r.statusCode === 409).map((r) => r.json().error)).toEqual([
      "voucher_used_up",
      "voucher_used_up",
    ]);
    const [n] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from platform_voucher_redemptions r join platform_vouchers v on v.id = r.voucher_id where v.code = 'PRO-RACE'`;
    expect(n!.n).toBe(1);
  });

  it("are for anyone or for one learner, and checked on use", async () => {
    const someone = await learner();
    await voucher({
      code: "PRO-SPRING",
      percentOff: 20,
      appliesTo: "premium",
      duration: "months",
      durationMonths: 3,
      maxRedemptions: 1,
    });

    // At checkout: Stripe gets a coupon for three months, and the Checkout carries it.
    const buyer = await learner();
    const r = await call(buyer, "POST", "/v1/premium/checkout", {
      interval: "month",
      acceptTerms: true,
      voucher: "pro-spring",
    });
    expect(r.statusCode, r.body).toBe(200);
    const coupon = coupons.at(-1)!;
    expect(coupon.form).toMatchObject({
      duration: "repeating",
      duration_in_months: "3",
      percent_off: "20",
      name: "PRO-SPRING",
    });
    expect(sessions.get(sessionOf(r.json().url))!.form["discounts[0][coupon]"]).toBe(coupon.id);
    // Used up for everyone else, and not twice for the buyer either.
    expect(
      (
        await call(someone, "POST", "/v1/premium/checkout", {
          interval: "month",
          acceptTerms: true,
          voucher: "PRO-SPRING",
        })
      ).json().error,
    ).toBe("voucher_used_up");
    const [redeemed] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from platform_voucher_redemptions r join platform_vouchers v on v.id = r.voucher_id where v.code = 'PRO-SPRING' and r.account_id = ${buyer.accountId}`;
    expect(redeemed!.n).toBe(1);

    // A personal voucher is nobody else's; one for courses on request isn't for Pro; a revoked or expired one isn't valid.
    const mine = await voucher({ percentOff: 50, accountId: buyer.accountId });
    expect(
      (
        await call(someone, "POST", "/v1/premium/checkout", {
          interval: "month",
          acceptTerms: true,
          voucher: mine.code,
        })
      ).json().error,
    ).toBe("voucher_invalid");
    const packs = await voucher({ percentOff: 10, appliesTo: "course_request" });
    expect(
      (
        await call(someone, "POST", "/v1/premium/checkout", {
          interval: "month",
          acceptTerms: true,
          voucher: packs.code,
        })
      ).json().error,
    ).toBe("voucher_not_for_this");
    await ctx.services.sql`update platform_vouchers set revoked_at = now() where id = ${packs.id}`;
    expect(
      (
        await call(someone, "POST", "/v1/premium/checkout", {
          interval: "month",
          acceptTerms: true,
          voucher: packs.code,
        })
      ).json().error,
    ).toBe("voucher_invalid");
    const old = await voucher({ percentOff: 10, validUntil: new Date(Date.now() - 60_000) });
    expect(
      (
        await call(someone, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true, voucher: old.code })
      ).json().error,
    ).toBe("voucher_expired");
  });

  it("can be entered later on a running subscription and works from the next payment, one at a time", async () => {
    const buyer = await learner();
    const r = await call(buyer, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true });
    const sid = sessionOf(r.json().url),
      subId = complete(sid);
    await hook("checkout.session.completed", { id: sid, object: "checkout.session" });
    await voucher({ code: "COMEBACK-5", amountOffCents: 500, currency: "eur", appliesTo: "premium" });
    const after = await call(buyer, "POST", "/v1/premium/voucher", { code: "comeback-5" });
    expect(after.statusCode, after.body).toBe(200);
    expect(subs.get(subId)!.discounts).toEqual([`di_${coupons.at(-1)!.id}`]);
    expect(coupons.at(-1)!.form).toMatchObject({ duration: "once", amount_off: "500", currency: "eur" });
    expect((after.json() as PremiumView).subscription!.voucher).toMatchObject({
      code: "COMEBACK-5",
      amountOffCents: 500,
      duration: "once",
    });
    // A second voucher waits until this one has run out.
    const other = await voucher({ percentOff: 10, appliesTo: "premium" });
    expect((await call(buyer, "POST", "/v1/premium/voucher", { code: other.code })).json().error).toBe(
      "voucher_active",
    );
    // Without a running subscription there's nothing to enter it on.
    expect((await call(await learner(), "POST", "/v1/premium/voucher", { code: other.code })).json().error).toBe(
      "premium_not_subscribed",
    );

    // A course on request bought singly: all of it may go (an invoice of 0, for trying it out),
    // but not all but a few cents, which Stripe can't charge.
    const purchase = {
      kind: "course_request" as const,
      amountCents: 2000,
      currency: "eur",
      customer: { accountId: buyer.accountId, tenantId: null },
    };
    const all = await voucher({ percentOff: 100, appliesTo: "course_request" });
    expect(await platformVoucherFor(ctx.services.sql, all.code, purchase)).toMatchObject({ discountCents: 2000 });
    const almost = await voucher({ amountOffCents: 2000 - 29, currency: "eur", appliesTo: "course_request" });
    await expect(platformVoucherFor(ctx.services.sql, almost.code, purchase)).rejects.toMatchObject({
      code: "voucher_minimum",
    });
    const some = await voucher({ percentOff: 25, appliesTo: "course_request" });
    expect(await platformVoucherFor(ctx.services.sql, some.code, purchase)).toMatchObject({ discountCents: 500 });
  });
});
