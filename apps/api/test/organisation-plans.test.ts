import { createPublicPlanTestApp } from "./public-fixtures.js";
// Plans for organisations (ADR 0096): from a beta code, with platform vouchers, Free with its usage, buying,
// changing and cancelling a plan, a plan given by hand, quota warnings and a yearly plan moved to monthly. Three of
// them run in this order on one organisation (Free, then bought, then given by hand). Lab nodes and add-ons are in
// organisation-plans-addons.test.ts; fixtures in organisation-plans-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationPlanView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { sweepPlanUsage } from "../src/billing/usage.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, signup, type TestContext } from "./helpers.js";
import { SECRET, type PlanRow, IP, sessionOf, planFixtures } from "./organisation-plans-fixtures.js";

let ctx: TestContext,
  stripe: Server,
  owner: AuthResponse & { slug: string },
  original: PlanRow[],
  overrides: Partial<ReturnType<typeof loadConfig>>;
const {
  sessions,
  subs,
  coupons,
  products,
  schedules,
  invoices,
  declined,
  fakeStripe,
  nextTerm,
  complete,
  call,
  hook,
  setPlans,
  voucher,
} = planFixtures(
  () => ctx,
  () => original,
  0,
);

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  overrides = {
    webUrl: "https://academy.example.test",
    stripe: {
      secretKey: "sk_test_org",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  };
  ctx = await createPublicPlanTestApp(overrides);
  owner = await signup(ctx.app);
  original = await ctx.services.sql<
    PlanRow[]
  >`select key, published, learners, quotas from pricing_plans order by position`;
}, 120000);
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing comes back.
  await setPlans();
  await ctx.close();
  stripe?.close();
});

describe("plans for organisations", () => {
  it("from a beta code: chosen by the organisation once the beta's end is set, a smaller one too, replaced by its own (ADR 0408)", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    const org = await signup(ctx.app);
    const sql = ctx.services.sql;
    await sql`insert into organisation_plans (tenant_id, plan, note, beta) values (${org.user.tenantId}, 'enterprise', 'Closed beta', true)`;
    // During the beta, without an end: Enterprise, nothing to buy.
    let view = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(view).toMatchObject({ plan: "enterprise", source: "manual", beta: true, until: null, canBuy: false });
    expect((await call(org, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "month" })).json().error).toBe(
      "plan_manual",
    );

    // The team sets the beta's end: the organisation may choose, here a smaller plan.
    // fixed clock: 14 days ahead: far from any boundary
    const end = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
    await sql`update organisation_plans set until = ${end} where tenant_id = ${org.user.tenantId}`;
    view = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(view).toMatchObject({ plan: "enterprise", beta: true, until: end, canBuy: true });
    const r = await call(org, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "month" });
    expect(r.statusCode, r.body).toBe(200);
    complete(sessionOf(r.json().url));
    await hook("checkout.session.completed", { id: sessionOf(r.json().url) });
    // Its own plan replaces the beta plan at once.
    view = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(view).toMatchObject({ plan: "pro", source: "subscription", beta: false });

    // Without a plan of its own, a beta plan past its end leaves Free.
    const other = await signup(ctx.app);
    await sql`insert into organisation_plans (tenant_id, plan, until, note, beta) values (${other.user.tenantId}, 'enterprise', '2020-01-01', 'Closed beta', true)`;
    expect((await call(other, "GET", "/v1/admin/plan")).json()).toMatchObject({
      plan: "free",
      source: "free",
      beta: false,
      canBuy: true,
    });
    // A plan the team gives by hand still wins over a subscription and closes buying.
    const given = await signup(ctx.app);
    await sql`insert into organisation_plans (tenant_id, plan, until, note) values (${given.user.tenantId}, 'business', ${end}, 'Contract')`;
    expect((await call(given, "GET", "/v1/admin/plan")).json()).toMatchObject({
      plan: "business",
      source: "manual",
      beta: false,
      canBuy: false,
    });
  });

  it("take a platform voucher at checkout or later, the organisation's own or anyone's (ADR 0222)", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    const org = await signup(ctx.app),
      other = await signup(ctx.app);
    const theirs = await voucher({
      percentOff: 30,
      appliesTo: "organisation_plan",
      tenantId: org.user.tenantId,
      duration: "months",
      durationMonths: 6,
    });
    // Only that organisation redeems it.
    expect(
      (
        await call(other, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "month", voucher: theirs.code })
      ).json().error,
    ).toBe("voucher_invalid");
    const r = await call(org, "POST", "/v1/admin/plan/checkout", {
      plan: "pro",
      interval: "month",
      voucher: theirs.code,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(coupons.at(-1)!.form).toMatchObject({ duration: "repeating", duration_in_months: "6", percent_off: "30" });
    expect(sessions.get(sessionOf(r.json().url))!.form["discounts[0][coupon]"]).toBe(coupons.at(-1)!.id);
    const subId = complete(sessionOf(r.json().url));
    await hook("checkout.session.completed", { id: sessionOf(r.json().url) });
    expect(
      ((await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView).subscription!.voucher,
    ).toMatchObject({ code: theirs.code, percentOff: 30, months: 6 });

    // Later, on the other organisation's running plan: from its next payment.
    const r2 = await call(other, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "month" });
    const sub2 = complete(sessionOf(r2.json().url));
    await hook("checkout.session.completed", { id: sessionOf(r2.json().url) });
    const anyone = await voucher({ amountOffCents: 5000, currency: "eur", appliesTo: "organisation_plan" });
    const later = await call(other, "POST", "/v1/admin/plan/voucher", { code: anyone.code });
    expect(later.statusCode, later.body).toBe(200);
    expect(coupons.at(-1)!.form).toMatchObject({
      "applies_to[products][0]": "academy_org_plan_team",
      "applies_to[products][1]": "academy_org_plan_business",
      "applies_to[products][2]": "academy_org_plan_enterprise",
      "applies_to[products][3]": "academy_org_learner_pack",
      "applies_to[products][4]": "prod_0",
    });
    expect(subs.get(sub2)!.discounts).toEqual([`di_${coupons.at(-1)!.id}`]);
    expect((later.json() as OrganisationPlanView).subscription!.voucher).toMatchObject({
      code: anyone.code,
      amountOffCents: 5000,
      duration: "once",
    });
    // A voucher for learners' Pro isn't for a plan; the first organisation's plan has one running already.
    const pro = await voucher({ percentOff: 10, appliesTo: "premium" });
    expect((await call(org, "POST", "/v1/admin/plan/voucher", { code: pro.code })).json().error).toBe(
      "voucher_not_for_this",
    );
    expect((await call(org, "POST", "/v1/admin/plan/voucher", { code: anyone.code })).json().error).toBe(
      "voucher_active",
    );
    expect(subs.get(subId)!.discounts).toHaveLength(1);
    // The next test starts from unpublished plans.
    await setPlans();
  });

  it("shows Free with usage, and quotas only take effect once plans are published", async () => {
    const v = (await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(v).toMatchObject({
      plan: "free",
      source: "free",
      enforced: false,
      learners: 20,
      canBuy: false,
      subscription: null,
    });
    expect(v.usage).toMatchObject({ activeLearners: 0, creativeRooms: 0 });
    const learner = await addUser(ctx.app, owner, "student", IP);
    expect((await call(learner, "GET", "/v1/admin/plan")).statusCode).toBe(403);
    // Unpublished: a full media storage changes nothing.
    await setPlans((k, p) => (k === "free" ? { ...p, quotas: { ...p.quotas, mediaGb: 0, creativeRooms: 0 } } : p));
    expect(
      (
        await call(owner, "POST", "/v1/videos", {
          filename: "a.mp4",
          contentType: "video/mp4",
          sizeBytes: 1000,
          learningObjectId: randomUUID(),
          language: "en",
        })
      ).json().error,
    ).not.toBe("plan_quota_media");
    // Published: new files and rooms beyond the quota are refused.
    await setPlans((k, p) =>
      k === "free" ? { ...p, published: true, quotas: { ...p.quotas, mediaGb: 0, creativeRooms: 0 } } : p,
    );
    expect((await call(owner, "GET", "/v1/admin/plan")).json().enforced).toBe(true);
    expect(
      (
        await call(owner, "POST", "/v1/videos", {
          filename: "a.mp4",
          contentType: "video/mp4",
          sizeBytes: 1000,
          learningObjectId: randomUUID(),
          language: "en",
        })
      ).json().error,
    ).toBe("plan_quota_media");
    await call(owner, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true });
    expect(
      (await call(owner, "POST", "/v1/creative/spaces", { scope: "organisation", kind: "group", title: "Team" })).json()
        .error,
    ).toBe("plan_quota_creative");
  });

  it("buys a plan net with packs of learners, changes it with prorations and cancels it", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    let v = (await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(v.canBuy).toBe(true);
    expect(v.offers.map((o) => o.key)).toEqual(["pro", "business", "enterprise"]);
    // A product someone switched off in Stripe (or under an old name) is switched on again and renamed.
    products.set("academy_org_plan_business", { id: "academy_org_plan_business", name: "old", active: false });
    const r = await call(owner, "POST", "/v1/admin/plan/checkout", {
      plan: "business",
      interval: "month",
      extraPacks: 2,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(products.get("academy_org_plan_business")).toMatchObject({ active: true, name: "Academy Business" });
    const form = sessions.get(sessionOf(r.json().url))!.form;
    // The plans' own active products, never ones Checkout makes (those are inactive and can't be changed to later).
    expect(form).not.toHaveProperty("line_items[0][price_data][product_data][name]");
    expect(form).toMatchObject({
      mode: "subscription",
      "line_items[0][price_data][unit_amount]": "2000",
      "line_items[0][price_data][recurring][interval]": "month",
      "line_items[0][price_data][product]": "academy_org_plan_business",
      "line_items[1][price_data][product]": "academy_org_learner_pack",
      "line_items[1][quantity]": "2",
      "line_items[1][price_data][unit_amount]": "100",
      "tax_id_collection[enabled]": "true",
      success_url: "https://academy.example.test/admin/plan?checkout=done",
      // A company's purchase: never Klarna.
      "excluded_payment_method_types[0]": "klarna",
    });
    const subId = complete(sessionOf(r.json().url));
    expect((await hook("checkout.session.completed", { id: sessionOf(r.json().url) })).json().outcome).toBe(
      "organisation plan reconciled",
    );
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v).toMatchObject({
      plan: "business",
      source: "subscription",
      learners: 450,
      extraPacks: 2,
      subscription: { plan: "business", status: "active", extraPacks: 2 },
    });
    expect(
      (await call(owner, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "month" })).json().error,
    ).toBe("plan_subscribed");

    // Yearly Pro (shown as Team) without packs: the plan item changes, the pack item goes, Stripe prorates.
    // The fake refuses inactive products like Stripe does: a subscription bought before the plans had
    // their own products (Checkout's inactive ones, here prod_0/prod_1) still changes.
    expect(subs.get(subId)!.items.data[0].price.product).toBe("prod_0");
    v = (await call(owner, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "year", extraPacks: 0 })).json();
    expect(subs.get(subId)!.lastUpdate).toMatchObject({
      proration_behavior: "always_invoice",
      "items[0][price_data][unit_amount]": "10000",
      "items[0][price_data][product]": "academy_org_plan_team",
      "items[1][deleted]": "true",
    });
    expect(products.get("academy_org_plan_team")).toMatchObject({ name: "Academy Team", active: true });
    expect(v).toMatchObject({
      plan: "pro",
      learners: 80,
      subscription: { plan: "pro", interval: "year", amountCents: 10000, extraPacks: 0 },
    });
    // Packs again: a new item on the packs' own product.
    v = (
      await call(owner, "POST", "/v1/admin/plan/change", { plan: "business", interval: "year", extraPacks: 1 })
    ).json();
    expect(subs.get(subId)!.lastUpdate).toMatchObject({
      "items[0][price_data][product]": "academy_org_plan_business",
      "items[1][price_data][product]": "academy_org_learner_pack",
      "items[1][quantity]": "1",
    });
    expect(subs.get(subId)!.lastUpdate).not.toHaveProperty("items[1][id]");
    expect(v).toMatchObject({
      plan: "business",
      subscription: { plan: "business", interval: "year", amountCents: 20000, extraPacks: 1, extraCents: 1200 },
    });

    // Less (ADR 0412): Team without packs waits for the end of the paid year; until then nothing changes.
    const before = subs.get(subId)!.lastUpdate;
    v = (await call(owner, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "year", extraPacks: 0 })).json();
    expect(subs.get(subId)!.lastUpdate).toBe(before);
    const sched = schedules.get(subs.get(subId)!.schedule)!;
    expect(sched.form).toMatchObject({
      end_behavior: "release",
      proration_behavior: "none",
      "phases[0][items][0][quantity]": "1",
      "phases[0][items][1][quantity]": "1",
      "phases[1][items][0][price_data][unit_amount]": "10000",
      "phases[1][items][0][price_data][product]": "academy_org_plan_team",
      "phases[1][iterations]": "1",
    });
    expect(sched.form).not.toHaveProperty("phases[1][items][1][quantity]");
    expect(v).toMatchObject({
      plan: "business",
      learners: 350,
      subscription: {
        plan: "business",
        amountCents: 20000,
        extraPacks: 1,
        pendingChange: { plan: "pro", interval: "year", extraPacks: 0, amountCents: 10000 },
      },
    });
    // Withdrawn: the schedule is released and the plan goes on as it is.
    v = (await call(owner, "POST", "/v1/admin/plan/change/withdraw", {})).json();
    expect(sched.status).toBe("released");
    expect(v.subscription).toMatchObject({ plan: "business", pendingChange: null });
    // Chosen again, then the term ends: the webhook finds Team's items and Team becomes the plan.
    v = (await call(owner, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "year", extraPacks: 0 })).json();
    expect(v.subscription!.pendingChange).toMatchObject({ plan: "pro" });
    // A yearly to a monthly plan is less as well, whatever the prices; a new choice replaces the waiting one.
    v = (
      await call(owner, "POST", "/v1/admin/plan/change", { plan: "business", interval: "month", extraPacks: 1 })
    ).json();
    expect(v.subscription!.pendingChange).toMatchObject({ plan: "business", interval: "month", extraPacks: 1 });
    v = (await call(owner, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "year", extraPacks: 0 })).json();
    nextTerm(subId);
    expect((await hook("customer.subscription.updated", { id: subId })).json().outcome).toBe(
      "organisation plan reconciled",
    );
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v).toMatchObject({
      plan: "pro",
      learners: 80,
      subscription: { plan: "pro", interval: "year", amountCents: 10000, extraPacks: 0, pendingChange: null },
    });
    // Cancelling while a smaller plan waits releases it first.
    v = (await call(owner, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "month", extraPacks: 0 })).json();
    expect(v.subscription!.pendingChange).toMatchObject({ interval: "month" });
    const waiting = subs.get(subId)!.schedule;
    v = (await call(owner, "POST", "/v1/admin/plan/cancel")).json();
    expect(schedules.get(waiting)!.status).toBe("released");
    expect(v.subscription).toMatchObject({ cancelAtPeriodEnd: true, pendingChange: null });
    v = (await call(owner, "POST", "/v1/admin/plan/resume")).json();
    // The add-ons the console offers for the plan come with the page (ADR 0412).
    await ctx.services
      .sql`update organisation_addons set published = true where key in ('lab_node', 'factory_runs_25')`;
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v.addons.map((a) => a.key)).toEqual(["factory_runs_25"]);
    expect(v.addons[0]).toMatchObject({ kind: "one_time", onceCents: 500, effect: { factoryRuns: 25 } });
    expect(v.addons[0]).not.toHaveProperty("costCents");
    await ctx.services.sql`update organisation_addons set published = false`;

    v = (await call(owner, "POST", "/v1/admin/plan/cancel")).json();
    expect(v.subscription!.cancelAtPeriodEnd).toBe(true);
    v = (await call(owner, "POST", "/v1/admin/plan/resume")).json();
    expect(v.subscription!.cancelAtPeriodEnd).toBe(false);
    expect((await call(owner, "POST", "/v1/admin/plan/portal")).json().url).toBe("https://billing.stripe.test/org");
  });

  it("takes a plan the platform gave by hand, which wins over a subscription", async () => {
    const tenantId = owner.user.tenantId;
    // The admin console gives a plan by hand with an organisation_plans row.
    await ctx.services
      .sql`insert into organisation_plans (tenant_id, plan, extra_packs, note) values (${tenantId}, 'enterprise', 1, 'Vertrag 42')`;
    const v = (await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(v).toMatchObject({ plan: "enterprise", source: "manual", learners: 1000, canBuy: false });
    // Add-ons given with it count in its quotas (ADR 0412): two storage packs are 200 GB more media.
    const base = v.quotas.mediaGb;
    await ctx.services
      .sql`update organisation_plans set addons = '{"storage_100gb": 2, "lab_node": 1}' where tenant_id = ${tenantId}`;
    expect(((await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView).quotas.mediaGb).toBe(
      base + 200,
    );
    await ctx.services.sql`delete from organisation_plans where tenant_id = ${tenantId}`;
    expect(((await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView).source).toBe("subscription");
  });

  it("warns the administrators once at 80 % and once at 100 % of a quota", async () => {
    const other = await signup(ctx.app);
    const learners = [await addUser(ctx.app, other, "student", IP), await addUser(ctx.app, other, "student", IP)];
    for (const l of learners)
      await ctx.services.sql`insert into xapi_statements (id, tenant_id, user_id, verb, object_id, statement)
      values (${randomUUID()}, ${l.user.tenantId}, ${l.user.id}, 'experienced', 'test', '{}'::jsonb)`;
    await setPlans((k, p) => (k === "free" ? { ...p, published: true, learners: 2 } : p));
    const mails = ctx.services.mailer as MemoryMailer,
      before = mails.sent.length;
    const deps = { sql: ctx.services.sql, mailer: mails, webUrl: "https://academy.example.test" };
    await sweepPlanUsage(deps, { error: () => {} }, [other.user.tenantId]);
    await sweepPlanUsage(deps, { error: () => {} }, [other.user.tenantId]);
    const sent = mails.sent.slice(before).filter((m) => m.to === other.user.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("100");
    const [u] = await ctx.services.sql<
      { activeLearners: number }[]
    >`select active_learners from organisation_usage where tenant_id = ${other.user.tenantId}`;
    expect(u!.activeLearners).toBe(2);
  });

  it("moves a yearly plan to a bigger monthly one: at once for the rest of the year with a surcharge by days, then monthly", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    const org = await signup(ctx.app);
    const r = await call(org, "POST", "/v1/admin/plan/checkout", { plan: "pro", interval: "year" });
    expect(r.statusCode, r.body).toBe(200);
    const subId = complete(sessionOf(r.json().url));
    // The year began 100 days ago: 265 of 365 days are left.
    const day = 86400,
      start = Math.floor(Date.now() / 1000) - 100 * day - 3600;
    Object.assign(subs.get(subId)!, {
      current_period_start: start,
      current_period_end: start + 365 * day,
      default_payment_method: "pm_card",
    });
    expect((await hook("checkout.session.completed", { id: sessionOf(r.json().url) })).json().outcome).toBe(
      "organisation plan reconciled",
    );

    // Paying fails: nothing changes, the invoice is voided.
    declined.add(subs.get(subId)!.customer);
    let res = await call(org, "POST", "/v1/admin/plan/change", { plan: "business", interval: "month", extraPacks: 0 });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error).toBe("upgrade_payment_failed");
    const voided = [...invoices.values()].filter((i) => i.form.customer === subs.get(subId)!.customer);
    expect(voided.map((i) => i.status)).toEqual(["void"]);
    expect(subs.get(subId)!.items.data[0].price.unit_amount).toBe(10000);
    expect(subs.get(subId)!.schedule ?? null).toBeNull();

    // Paid: Business for the rest of the year, the difference of the two years pro rata by days on one invoice.
    declined.clear();
    res = await call(org, "POST", "/v1/admin/plan/change", { plan: "business", interval: "month", extraPacks: 0 });
    expect(res.statusCode, res.body).toBe(200);
    const mine = [...invoices.values()].filter(
      (i) => i.form.customer === subs.get(subId)!.customer && i.status !== "void",
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      status: "paid",
      form: {
        collection_method: "charge_automatically",
        pending_invoice_items_behavior: "exclude",
        default_payment_method: "pm_card",
      },
    });
    expect(mine[0]!.lines).toHaveLength(1);
    expect(mine[0]!.lines[0].form).toMatchObject({
      "price_data[unit_amount]": String(Math.round(((20000 - 10000) * 265) / 365)),
      "price_data[product]": "academy_org_plan_business",
    });
    expect(mine[0]!.lines[0].form.description).toContain("265 of 365 days");
    // No proration by Stripe on top: the plan item is Business's yearly price.
    expect(subs.get(subId)!.lastUpdate).toMatchObject({
      proration_behavior: "none",
      "items[0][price_data][unit_amount]": "20000",
      "items[0][price_data][recurring][interval]": "year",
    });
    const sched = schedules.get(subs.get(subId)!.schedule)!;
    expect(sched.form).toMatchObject({
      "phases[1][items][0][price_data][unit_amount]": "2000",
      "phases[1][items][0][price_data][recurring][interval]": "month",
    });
    let v = res.json() as OrganisationPlanView;
    expect(v).toMatchObject({
      plan: "business",
      subscription: {
        plan: "business",
        interval: "year",
        amountCents: 20000,
        pendingChange: {
          plan: "business",
          interval: "month",
          amountCents: 2000,
          from: new Date((start + 365 * day) * 1000).toISOString(),
        },
      },
    });

    // The year ends: monthly Business.
    nextTerm(subId);
    expect((await hook("customer.subscription.updated", { id: subId })).json().outcome).toBe(
      "organisation plan reconciled",
    );
    v = (await call(org, "GET", "/v1/admin/plan")).json();
    expect(v.subscription).toMatchObject({
      plan: "business",
      interval: "month",
      amountCents: 2000,
      pendingChange: null,
    });
  });
});
