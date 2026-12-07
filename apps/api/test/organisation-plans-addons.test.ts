import { createPublicPlanTestApp } from "./public-fixtures.js";
// Plans for organisations, continued: a lab node of the organisation's own (ADR 0415), its set-up ticket, add-ons
// booked with the plan in one Checkout (ADR 0419) and a Checkout started again. Its own file to keep
// organisation-plans.test.ts small; every test signs up its own organisation (fixtures in organisation-plans-fixtures.ts).
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrganisationPlanView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { sweepRecurringAddons } from "../src/billing/recurring-addons.js";
import { signup, type TestContext } from "./helpers.js";
import { SECRET, type Obj, n, type PlanRow, sessionOf, planFixtures } from "./organisation-plans-fixtures.js";

let ctx: TestContext, stripe: Server, original: PlanRow[], overrides: Partial<ReturnType<typeof loadConfig>>;
const { sessions, subs, schedules, deletedItems, fakeStripe, nextTerm, complete, call, hook, setPlans } = planFixtures(
  () => ctx,
  () => original,
  100_000,
);

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  overrides = {
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process
      // (ensureProduct in src/billing/subscriptions/products.ts), and this file's double starts without them.
      secretKey: "sk_test_org_addons",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  };
  ctx = await createPublicPlanTestApp(overrides);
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
  it("sells a lab node of the organisation's own: ordered, billed once connected, ended with the term (ADR 0415)", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    await ctx.services.sql`update organisation_addons set published = true where key = 'lab_node'`;
    const org = await signup(ctx.app);
    const r = await call(org, "POST", "/v1/admin/plan/checkout", { plan: "business", interval: "month" });
    const subId = complete(sessionOf(r.json().url));
    await hook("checkout.session.completed", { id: sessionOf(r.json().url) });
    // Ordered: a ticket for the platform's team, nothing on the subscription yet.
    const o = await call(org, "POST", "/v1/admin/addons/lab-node", {});
    expect(o.statusCode, o.body).toBe(201);
    expect(o.json().addon).toMatchObject({
      addon: "lab_node",
      status: "requested",
      unitCents: 250,
      interval: "month",
    });
    const [t] = await ctx.services.sql<
      { queue: string; subject: string }[]
    >`select t.queue, t.subject from support_tickets t join organisation_subscription_addons a on a.ticket_id = t.id where a.id = ${o.json().addon.id}`;
    expect(t).toMatchObject({ queue: "platform" });
    expect(subs.get(subId)!.items.data).toHaveLength(1);
    // The most the catalogue allows, also for orders at the same moment.
    const max = (
      await ctx.services.sql<
        { max: number }[]
      >`select max_quantity as max from organisation_addons where key = 'lab_node'`
    )[0]!.max;
    await ctx.services.sql`update organisation_addons set max_quantity = 1 where key = 'lab_node'`;
    const more = await Promise.all([1, 2, 3].map(() => call(org, "POST", "/v1/admin/addons/lab-node", {})));
    expect(more.map((x) => x.json().error)).toEqual(["addon_quantity", "addon_quantity", "addon_quantity"]);
    await ctx.services.sql`update organisation_addons set max_quantity = 2 where key = 'lab_node'`;
    const race = await Promise.all([1, 2, 3].map(() => call(org, "POST", "/v1/admin/addons/lab-node", {})));
    expect(race.filter((x) => x.statusCode === 201)).toHaveLength(1);
    const extra = race.find((x) => x.statusCode === 201)!.json().addon.id as string;
    await ctx.services.sql`delete from organisation_subscription_addons where id = ${extra}`;
    await ctx.services.sql`update organisation_addons set max_quantity = ${max} where key = 'lab_node'`;
    // Team doesn't come with a lab node: no change to it while one is there.
    expect(
      (await call(org, "POST", "/v1/admin/plan/change", { plan: "pro", interval: "month", extraPacks: 0 })).json()
        .error,
    ).toBe("addon_blocks_plan");
    // The team connects a node of the organisation's own: the next sweep bills it, pro rata.
    const sweep = () =>
      sweepRecurringAddons({
        sql: ctx.services.sql,
        config: ctx.config,
        mailer: ctx.services.mailer,
        log: {
          warn: () => {},
          error: (e: unknown) => {
            throw e;
          },
        },
      });
    await sweep();
    expect(subs.get(subId)!.items.data).toHaveLength(1);
    await ctx.services
      .sql`insert into lab_nodes (name, tenant_id, token_hash, status) values (${`node-${n}`}, ${org.user.tenantId}, ${`hash-${randomUUID()}`}, 'active')`;
    await sweep();
    const item = subs.get(subId)!.items.data.find((i: Obj) => i.price.product === "academy_addon_lab_node");
    expect(item).toMatchObject({
      price: { unit_amount: 250, recurring: { interval: "month" } },
      metadata: { academy_addon_item: o.json().addon.id },
    });
    expect(item.form).toMatchObject({ proration_behavior: "always_invoice" });
    let v = (await call(org, "POST", "/v1/admin/plan/sync")).json() as OrganisationPlanView;
    expect(v.recurringAddons[0]).toMatchObject({ status: "active" });
    // Yearly: the node's item follows at its yearly price, in the same update.
    v = (
      await call(org, "POST", "/v1/admin/plan/change", { plan: "business", interval: "year", extraPacks: 0 })
    ).json();
    expect(v.subscription).toMatchObject({ interval: "year", amountCents: 20000 });
    expect(v.recurringAddons[0]).toMatchObject({ status: "active", unitCents: 2500, interval: "year" });
    // Back to monthly waits for the year's end, the node along with it.
    v = (
      await call(org, "POST", "/v1/admin/plan/change", { plan: "business", interval: "month", extraPacks: 0 })
    ).json();
    expect(schedules.get(subs.get(subId)!.schedule)!.form).toMatchObject({
      "phases[1][items][1][price_data][product]": "academy_addon_lab_node",
      "phases[1][items][1][price_data][unit_amount]": "250",
      "phases[1][items][1][metadata][academy_addon_item]": o.json().addon.id,
    });
    nextTerm(subId);
    await hook("customer.subscription.updated", { id: subId });
    v = (await call(org, "GET", "/v1/admin/plan")).json();
    expect(v.subscription).toMatchObject({ interval: "month", amountCents: 2000, pendingChange: null });
    expect(v.recurringAddons[0]).toMatchObject({ status: "active", unitCents: 250, interval: "month" });
    // Cancelled: it runs until the term ends; its item goes a day before, without credit.
    v = (await call(org, "POST", `/v1/admin/addons/recurring/${o.json().addon.id}/cancel`, {})).json();
    const ending = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(ending.recurringAddons[0]).toMatchObject({ status: "ending" });
    expect(ending.recurringAddons[0]!.endsAt).toBe(ending.subscription!.periodEnd);
    await sweep();
    expect(deletedItems).toHaveLength(0);
    await ctx.services
      .sql`update organisation_subscription_addons set ends_at = now() + interval '2 hours' where id = ${o.json().addon.id}`;
    await sweep();
    expect(deletedItems.at(-1)).toMatchObject({ query: "none" });
    v = (await call(org, "POST", "/v1/admin/plan/sync")).json();
    expect(v.recurringAddons[0]).toMatchObject({ status: "ended" });
    // Keeping an ended one is the wrong state (409); an unknown one is 404, as for cancelling.
    expect((await call(org, "POST", `/v1/admin/addons/recurring/${o.json().addon.id}/keep`, {})).statusCode).toBe(409);
    expect(
      (await call(org, "POST", "/v1/admin/addons/recurring/00000000-0000-4000-8000-000000000000/keep", {})).statusCode,
    ).toBe(404);
    expect(subs.get(subId)!.items.data.some((i: Obj) => i.price.product === "academy_addon_lab_node")).toBe(false);
    await ctx.services.sql`update organisation_addons set published = false`;
    await setPlans();
  });

  it("closes the team's set-up ticket with a note when a lab node is withdrawn before it is set up", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    await ctx.services.sql`update organisation_addons set published = true where key = 'lab_node'`;
    const org = await signup(ctx.app);
    const r = await call(org, "POST", "/v1/admin/plan/checkout", { plan: "business", interval: "month" });
    complete(sessionOf(r.json().url));
    await hook("checkout.session.completed", { id: sessionOf(r.json().url) });
    const o = await call(org, "POST", "/v1/admin/addons/lab-node", {});
    expect(o.statusCode, o.body).toBe(201);
    const id = o.json().addon.id as string;
    const v = (await call(org, "POST", `/v1/admin/addons/recurring/${id}/cancel`, {})).json();
    expect(v.addon).toMatchObject({ status: "ended" });
    const [t] = await ctx.services.sql<{ id: string; status: string; resolvedAt: Date | null }[]>`
      select t.id, t.status, t.resolved_at from support_tickets t join organisation_subscription_addons a on a.ticket_id = t.id where a.id = ${id}`;
    expect(t).toMatchObject({ status: "closed" });
    expect(t!.resolvedAt).not.toBeNull();
    const notes = await ctx.services.sql<{ body: string; authorUserId: string | null }[]>`
      select body, author_user_id from support_ticket_messages where ticket_id = ${t!.id} order by created_at`;
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatchObject({ authorUserId: org.user.id });
    expect(notes[1]!.body).toContain("withdrawn");
    const [event] = await ctx.services.sql<
      { value: string }[]
    >`select value from support_ticket_events where ticket_id = ${t!.id} and kind = 'status'`;
    expect(event!.value).toBe("closed");
    await ctx.services.sql`update organisation_addons set published = false`;
    await setPlans();
  });

  it("books add-ons with the plan in one Checkout: paid once on its first invoice, lab nodes ordered with it (ADR 0419)", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    await ctx.services
      .sql`update organisation_addons set published = true where key in ('lab_node', 'factory_runs_25', 'onboarding_business', 'onboarding_team', 'consulting_hour')`;
    const org = await signup(ctx.app);
    let v = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    // The dialog sees every published add-on with its plans, not only those of today's plan (Free).
    const runs = v.catalogue.find((a) => a.key === "factory_runs_25")!,
      onboarding = v.catalogue.find((a) => a.key === "onboarding_business")!;
    expect(v.catalogue.find((a) => a.key === "lab_node")?.plans).toEqual(
      expect.arrayContaining(["business", "enterprise"]),
    );
    expect(v.catalogue.some((a) => a.key === "storage_100gb")).toBe(false);
    // Only add-ons for the chosen plan, paid once or a lab node; asked-for ones are asked for on the page.
    expect(
      (
        await call(org, "POST", "/v1/admin/plan/checkout", {
          plan: "business",
          interval: "month",
          addons: [{ addon: "onboarding_team", quantity: 1 }],
        })
      ).json().error,
    ).toBe("addon_unavailable");
    expect(
      (
        await call(org, "POST", "/v1/admin/plan/checkout", {
          plan: "business",
          interval: "month",
          addons: [{ addon: "consulting_hour", quantity: 3 }],
        })
      ).json().error,
    ).toBe("addon_unavailable");
    expect(
      (
        await call(org, "POST", "/v1/admin/plan/checkout", {
          plan: "business",
          interval: "month",
          addons: [{ addon: "factory_runs_25", quantity: runs.maxQuantity + 1 }],
        })
      ).json().error,
    ).toBe("addon_quantity");

    const r = await call(org, "POST", "/v1/admin/plan/checkout", {
      plan: "business",
      interval: "year",
      extraPacks: 1,
      addons: [
        { addon: "factory_runs_25", quantity: 2 },
        { addon: "onboarding_business", quantity: 1 },
        { addon: "lab_node", quantity: 1 },
      ],
    });
    expect(r.statusCode, r.body).toBe(200);
    const sessionId = sessionOf(r.json().url);
    const form = sessions.get(sessionId)!.form;
    // Plan and packs yearly; the add-ons paid once as lines without an interval; the lab node isn't charged yet.
    expect(form).toMatchObject({
      mode: "subscription",
      "line_items[0][price_data][recurring][interval]": "year",
      "line_items[1][price_data][product]": "academy_org_learner_pack",
      "line_items[1][price_data][recurring][interval]": "year",
      "line_items[2][price_data][product]": "academy_addon_factory_runs_25",
      "line_items[2][quantity]": "2",
      "line_items[2][price_data][unit_amount]": String(runs.onceCents),
      "line_items[3][price_data][product]": "academy_addon_onboarding_business",
      "line_items[3][price_data][unit_amount]": String(onboarding.onceCents),
    });
    expect(form).not.toHaveProperty("line_items[2][price_data][recurring][interval]");
    expect(form).not.toHaveProperty("line_items[4][quantity]");
    v = (await call(org, "GET", "/v1/admin/plan")).json();
    expect(v.addonOrders.map((o) => [o.addon, o.status]).sort()).toEqual([
      ["factory_runs_25", "pending"],
      ["onboarding_business", "pending"],
    ]);
    expect(v.recurringAddons).toMatchObject([{ addon: "lab_node", status: "requested", interval: "year" }]);
    // Nobody is told of the node before the plan is paid.
    const sweep = () =>
      sweepRecurringAddons({
        sql: ctx.services.sql,
        config: ctx.config,
        mailer: ctx.services.mailer,
        log: {
          warn: () => {},
          error: (e: unknown) => {
            throw e;
          },
        },
      });
    await sweep();
    const ticketOf = async () =>
      (
        await ctx.services.sql<
          { ticketId: string | null }[]
        >`select ticket_id from organisation_subscription_addons where tenant_id = ${org.user.tenantId}`
      )[0]!.ticketId;
    expect(await ticketOf()).toBeNull();

    // Paid: the subscription holds plan and packs only; the runs are there, onboarding is a ticket, the node is asked for.
    const subId = complete(sessionId);
    expect((await hook("checkout.session.completed", { id: sessionId })).json().outcome).toBe(
      "organisation plan reconciled",
    );
    expect(subs.get(subId)!.items.data).toHaveLength(2);
    v = (await call(org, "GET", "/v1/admin/plan")).json();
    expect(v.subscription).toMatchObject({ plan: "business", interval: "year", extraPacks: 1, status: "active" });
    expect(v.usage.runCredits).toBe(50);
    expect(Object.fromEntries(v.addonOrders.map((o) => [o.addon, o.status]))).toEqual({
      factory_runs_25: "fulfilled",
      onboarding_business: "paid",
    });
    const [onboardingTicket] = await ctx.services.sql<
      { ticketId: string | null }[]
    >`select ticket_id from organisation_addon_orders where tenant_id = ${org.user.tenantId} and addon = 'onboarding_business'`;
    expect(onboardingTicket!.ticketId).not.toBeNull();
    await sweep();
    expect(await ticketOf()).not.toBeNull();
    await ctx.services.sql`update organisation_addons set published = false`;
    await setPlans();
  });

  it("drops what was booked with a Checkout someone starts again", async () => {
    await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
    await ctx.services
      .sql`update organisation_addons set published = true where key in ('lab_node', 'factory_runs_25')`;
    const org = await signup(ctx.app);
    const first = await call(org, "POST", "/v1/admin/plan/checkout", {
      plan: "business",
      interval: "month",
      addons: [
        { addon: "factory_runs_25", quantity: 1 },
        { addon: "lab_node", quantity: 1 },
      ],
    });
    expect(first.statusCode, first.body).toBe(200);
    // A pack bought on its own meanwhile leaves the plan's Checkout alone.
    expect(
      (await call(org, "POST", "/v1/admin/addons/checkout", { addon: "factory_runs_25", quantity: 1 })).statusCode,
    ).toBe(200);
    expect(sessions.get(sessionOf(first.json().url))!.status).toBe("open");
    const again = await call(org, "POST", "/v1/admin/plan/checkout", { plan: "business", interval: "month" });
    expect(again.statusCode, again.body).toBe(200);
    expect(sessions.get(sessionOf(first.json().url))!.status).toBe("expired");
    const v = (await call(org, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    // The pack bought on its own waits for its payment; the one booked with the first Checkout is gone (the list leaves expired ones out).
    expect(v.addonOrders.map((o) => o.status)).toEqual(["pending"]);
    const statuses = await ctx.services.sql<
      { status: string }[]
    >`select status from organisation_addon_orders where tenant_id = ${org.user.tenantId} order by created_at`;
    expect(statuses.map((x) => x.status)).toEqual(["expired", "pending"]);
    expect(v.recurringAddons.every((a) => a.status === "ended")).toBe(true);
    // A wrong add-on choice leaves the waiting Checkout as it is.
    expect(
      (
        await call(org, "POST", "/v1/admin/plan/checkout", {
          plan: "business",
          interval: "month",
          addons: [{ addon: "consulting_hour", quantity: 3 }],
        })
      ).json().error,
    ).toBe("addon_unavailable");
    expect(sessions.get(sessionOf(again.json().url))!.status).toBe("open");
    // Two administrators at once: one Checkout waits, never two.
    const both = await Promise.all(
      [1, 2].map(() => call(org, "POST", "/v1/admin/plan/checkout", { plan: "business", interval: "month" })),
    );
    expect(
      both.some((r) => r.statusCode === 200),
      both.map((r) => r.body).join(" "),
    ).toBe(true);
    const waiting = await ctx.services
      .sql`select id from organisation_subscriptions where tenant_id = ${org.user.tenantId} and status = 'pending'`;
    expect(waiting).toHaveLength(1);
    await ctx.services.sql`update organisation_addons set published = false`;
    await setPlans();
  });
});
