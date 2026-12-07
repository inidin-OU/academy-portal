import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for add-ons on a plan change (reconcileOrg in billing/subscriptions.ts): which add-on items the
 * next term's schedule takes and at what price, an ending one dropped when that term begins, add-on items moved to
 * a new interval at once, a plan they don't fit refused before the waiting change is touched, and a lab node
 * connected while a change waits (recurring-addons.ts calls refreshOrg with that change). Helpers in
 * subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { refreshOrg } from "../src/billing/subscriptions.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sendBlockedPlanNotices } from "../src/billing/subscriptions/plan-notices.js";
import { sweepRecurringAddons } from "../src/billing/recurring-addons.js";
import { HttpError } from "../src/errors.js";
import { type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type Obj, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, pinKit, recordingStripe, type Running } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  700_000,
);
const { subs, schedules, nextTerm, call, setPlans } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_addons",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.server.address() as AddressInfo).port}`,
      automaticTax: true,
      invoices: false,
    },
  });
  original = await ctx.services.sql<
    PlanRow[]
  >`select key, published, learners, quotas from pricing_plans order by position`;
  await setPlans((k, p) => (k === "free" ? p : { ...p, published: true }));
}, 120000);
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing and add-ons come back.
  await ctx.services.sql`update organisation_addons set published = false`;
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

const read = (run: Running) => [`GET checkout/sessions/${run.sessionId}`, `GET subscriptions/${run.subId}`];
/** An add-on row as stored, as a plain object. */
const addonRow = async (id: string) => ({
  ...(
    await ctx.services.sql<
      { status: string; unitCents: number; interval: string; stripeItemId: string | null; endedAt: Date | null }[]
    >`select status, unit_cents, interval, stripe_item_id, ended_at
        from organisation_subscription_addons where id = ${id}`
  )[0]!,
});
/** The lab node's net price per month, as the schedule and a new interval take it. */
const NODE_MONTH = 250,
  NODE_YEAR = 2500;
const nodePrice = (prefix: string, unit: number, interval: string) => ({
  [`${prefix}[price_data][currency]`]: "eur",
  [`${prefix}[price_data][unit_amount]`]: String(unit),
  [`${prefix}[price_data][recurring][interval]`]: interval,
  [`${prefix}[price_data][product]`]: "academy_addon_lab_node",
  [`${prefix}[price_data][tax_behavior]`]: "exclusive",
  [`${prefix}[quantity]`]: "1",
});

it("the next term's schedule takes active add-ons at its price, not ending ones; that term ends them", async () => {
  // Yearly Business to monthly Business: not an upgrade (the same yearly total), so it waits for the year's end.
  const run = await kit.running({ plan: "business", interval: "year" });
  const active = await kit.addonItem(run, NODE_YEAR, "year");
  const ending = await kit.addonItem(run, NODE_YEAR, "year", "ending");
  const [planItem] = (subs.get(run.subId)!.items.data as { id: string }[]).map((i) => i.id);
  await refreshOrg(kit.deps(), run.id);
  let from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "month", extraPacks: 0 } });
  const schedule = subs.get(run.subId)!.schedule as string;
  expect(stripe.trail(from)).toEqual([
    ...read(run),
    "POST subscription_schedules",
    `POST subscription_schedules/${schedule}`,
    read(run)[1],
  ]);
  const form = stripe.since(from)[3]!.form;
  // Today's phase keeps every item, the ending one too.
  expect(Object.entries(form).filter(([k]) => k.startsWith("phases[0][items]"))).toEqual([
    ["phases[0][items][0][price]", `price_${planItem}`],
    ["phases[0][items][0][quantity]", "1"],
    ["phases[0][items][1][price]", `price_si_pin_${active}`],
    ["phases[0][items][1][quantity]", "1"],
    ["phases[0][items][2][price]", `price_si_pin_${ending}`],
    ["phases[0][items][2][quantity]", "1"],
  ]);
  expect(Object.fromEntries(Object.entries(form).filter(([k]) => k.startsWith("phases[1][items][1]")))).toEqual({
    ...nodePrice("phases[1][items][1]", NODE_MONTH, "month"),
    "phases[1][items][1][metadata][academy_addon_item]": active,
  });
  expect(form).not.toHaveProperty("phases[1][items][2][quantity]");
  expect((await kit.row(run.id)).pendingChange).toMatchObject({ addonUnits: { [active]: NODE_MONTH } });
  expect(Object.keys((await kit.row(run.id)).pendingChange!.addonUnits ?? {})).toEqual([active]);

  // The year ends: the change becomes the plan, the active node is monthly, the ending one is gone.
  nextTerm(run.subId);
  from = stripe.mark();
  await refreshOrg(kit.deps(), run.id);
  expect(stripe.trail(from)).toEqual(read(run));
  expect(await kit.row(run.id)).toMatchObject({ interval: "month", amountCents: 2000, pendingChange: null });
  const monthly = subs.get(run.subId)!.items.data.find((i: Obj) => i.metadata?.academy_addon_item === active);
  expect(await addonRow(active)).toMatchObject({
    status: "active",
    unitCents: NODE_MONTH,
    interval: "month",
    stripeItemId: monthly.id,
  });
  const gone = await addonRow(ending);
  expect(gone).toMatchObject({ status: "ended" });
  expect(gone.endedAt).not.toBeNull();
});

it("a new interval at once: add-on items move in the same update; a requested one stays", async () => {
  // Monthly Business to yearly Business: more, so now.
  const run = await kit.running({ plan: "business", interval: "month" });
  const active = await kit.addonItem(run, NODE_MONTH, "month");
  const [requested] = await ctx.services.sql<{ id: string }[]>`insert into organisation_subscription_addons
    (tenant_id, subscription_id, addon, status, unit_cents, interval)
    values (${run.org.user.tenantId}, ${run.id}, 'lab_node', 'requested', ${NODE_MONTH}, 'month') returning id`;
  const [planItem] = (subs.get(run.subId)!.items.data as { id: string }[]).map((i) => i.id);
  const from = stripe.mark();
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "year", extraPacks: 0 } });
  expect(stripe.trail(from)).toEqual([...read(run), `POST subscriptions/${run.subId}`, read(run)[1]]);
  expect(stripe.since(from)[2]!.form).toEqual({
    "items[0][id]": planItem,
    "items[0][price_data][currency]": "eur",
    "items[0][price_data][unit_amount]": "20000",
    "items[0][price_data][recurring][interval]": "year",
    "items[0][price_data][product]": "academy_org_plan_business",
    "items[0][price_data][tax_behavior]": "exclusive",
    "items[0][quantity]": "1",
    "items[1][id]": `si_pin_${active}`,
    ...nodePrice("items[1]", NODE_YEAR, "year"),
    "items[1][metadata][academy_addon_item]": active,
    proration_behavior: "always_invoice",
    cancel_at_period_end: "false",
  });
  expect(await addonRow(active)).toMatchObject({ status: "active", unitCents: NODE_YEAR, interval: "year" });
  expect(await addonRow(requested!.id)).toMatchObject({
    status: "requested",
    unitCents: NODE_MONTH,
    interval: "month",
  });
  // The sweep below must not take it up: it was only here to be left alone.
  await ctx.services.sql`update organisation_subscription_addons set status = 'ended' where id = ${requested!.id}`;
});

it("a plan the add-ons aren't for: 409 addon_blocks_plan after the reads, the waiting change kept", async () => {
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  await kit.addonItem(run, NODE_MONTH, "month");
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "month", extraPacks: 0 } });
  const schedule = subs.get(run.subId)!.schedule as string;
  const from = stripe.mark();
  const err = await failure(
    refreshOrg(kit.deps(), run.id, { change: { plan: "pro", interval: "month", extraPacks: 0 } }),
  );
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "addon_blocks_plan",
    message: `Academy lab node runs until ${new Date(subs.get(run.subId)!.current_period_end * 1000).toISOString()}. Cancel it first or schedule the change for that date.`,
  });
  expect(stripe.trail(from)).toEqual(read(run));
  expect(schedules.get(schedule)!.status).toBe("active");
  // A refusal of the choice isn't a failed sync.
  expect(await kit.row(run.id)).toMatchObject({
    scheduleId: schedule,
    pendingChange: { plan: "business", extraPacks: 0 },
    syncError: false,
  });
});

/** A booked node without a billable Stripe item yet. */
async function requestedNode(run: Running) {
  const [row] = await ctx.services.sql<{ id: string }[]>`insert into organisation_subscription_addons
    (tenant_id, subscription_id, addon, status, unit_cents, interval) values
    (${run.org.user.tenantId}, ${run.id}, 'lab_node', 'requested', ${NODE_MONTH}, 'month') returning id`;
  return row!.id;
}

const team = { plan: "pro", interval: "month", extraPacks: 0 } as const;

it("refuses new recurring and one-time orders against the next plan before creating any checkout or ticket", async () => {
  await ctx.services
    .sql`update organisation_addons set published = true where key in ('lab_node','onboarding_business')`;
  const run = await kit.running({ plan: "business", interval: "month" });
  await refreshOrg(kit.deps(), run.id, { change: team });
  const from = stripe.mark();
  for (const [path, body] of [
    ["lab-node", {}],
    ["checkout", { addon: "onboarding_business", quantity: 1 }],
  ] as const) {
    const result = await call(run.org, "POST", `/v1/admin/addons/${path}`, body);
    expect(result.statusCode, result.body).toBe(409);
    expect(result.json().error).toBe("addon_blocks_plan");
  }
  expect(stripe.trail(from)).toEqual([]);
  expect(
    await ctx.services.sql`select id from organisation_subscription_addons where subscription_id = ${run.id}`,
  ).toHaveLength(0);
});

it("ends only the confirmed orders together when the target term begins, including an independently cancelled node", async () => {
  const run = await kit.running({ plan: "business", interval: "month" });
  const active = await kit.addonItem(run, NODE_MONTH, "month");
  const requested = await requestedNode(run);
  const ending = await kit.addonItem(run, NODE_MONTH, "month", "ending");
  const end = new Date(subs.get(run.subId)!.current_period_end * 1000);
  await ctx.services.sql`update organisation_subscription_addons set ends_at = ${end} where id = ${ending}`;
  const selected = { ...team, cancelAddons: [active, requested], atPeriodEnd: true };
  await expect(
    refreshOrg(kit.deps(), run.id, { change: { ...selected, cancelAddons: [active] } }),
  ).rejects.toMatchObject({ code: "addon_blocks_plan" });
  await refreshOrg(kit.deps(), run.id, { change: selected });
  expect((await addonRow(active)).status).toBe("active");
  expect((await addonRow(requested)).status).toBe("requested");
  await refreshOrg(kit.deps(), run.id, { withdrawChange: true });
  expect((await addonRow(active)).status).toBe("active");
  expect((await addonRow(requested)).status).toBe("requested");
  expect((await addonRow(ending)).status).toBe("ending");
  await refreshOrg(kit.deps(), run.id, { change: selected });
  nextTerm(run.subId);
  await refreshOrg(kit.deps(), run.id);
  for (const id of [active, requested, ending]) expect((await addonRow(id)).status).toBe("ended");
  expect(await kit.row(run.id)).toMatchObject({ plan: "pro", pendingChange: null, syncError: false });
});

it.each([false, true])(
  "withdraws all conditional cancellations and notifies the owner once, phase already started: %s",
  async (started) => {
    const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
    const active = await kit.addonItem(run, NODE_MONTH, "month");
    const confirmed = await requestedNode(run);
    await refreshOrg(kit.deps(), run.id, { change: { ...team, cancelAddons: [active, confirmed] } });
    // An order left by an older worker was not one of the individually confirmed cancellations.
    const newer = await requestedNode(run);
    if (started) nextTerm(run.subId);
    await refreshOrg(kit.deps(), run.id);
    await refreshOrg(kit.deps(), run.id);
    expect(await kit.row(run.id)).toMatchObject({
      plan: "business",
      extraPacks: 1,
      pendingChange: null,
      scheduleId: null,
      syncError: false,
    });
    expect((await addonRow(active)).status).toBe("active");
    for (const id of [confirmed, newer]) expect((await addonRow(id)).status).toBe("requested");
    expect(subs.get(run.subId)!.items.data.some((i: Obj) => i.metadata?.academy_addon_item === active)).toBe(true);
    const mailer = ctx.services.mailer as MemoryMailer;
    for (let i = 0; i < 2; i++) await sendBlockedPlanNotices(ctx.services.sql, mailer, ctx.config.webUrl);
    const notices = mailer.sent.filter(
      (mail) => mail.to === run.org.user.email && mail.subject.includes("Scheduled plan change withdrawn"),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]!.text).toContain("/admin/plan");
    await ctx.services
      .sql`update organisation_subscription_addons set status = 'ended' where id = any(${[confirmed, newer]})`;
  },
);

it("keeps a paid node through its term even when an immediate upgrade is requested", async () => {
  const run = await kit.running({ plan: "business", interval: "month" });
  await kit.addonItem(run, NODE_MONTH, "month");
  // Team yearly (119000) costs more than today's Business month (2000), an immediate change without the node.
  await expect(refreshOrg(kit.deps(), run.id, { change: { ...team, interval: "year" } })).rejects.toMatchObject({
    code: "addon_blocks_plan",
    message: expect.stringContaining("runs until"),
  });
  expect(subs.get(run.subId)!.schedule ?? null).toBeNull();
});

it("a lab node connected while a smaller plan waits: its item, then the change made again with the node", async () => {
  await ctx.services.sql`update organisation_addons set published = true where key = 'lab_node'`;
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "month", extraPacks: 0 } });
  const old = subs.get(run.subId)!.schedule as string;
  const o = await call(run.org, "POST", "/v1/admin/addons/lab-node", {});
  expect(o.statusCode, o.body).toBe(201);
  const node = o.json().addon.id as string;
  await ctx.services.sql`insert into lab_nodes (name, tenant_id, token_hash, status)
    values (${`pin-${randomUUID().slice(0, 8)}`}, ${run.org.user.tenantId}, ${`hash-${randomUUID()}`}, 'active')`;
  const errors: unknown[] = [];
  const from = stripe.mark();
  await sweepRecurringAddons({
    sql: ctx.services.sql,
    config: ctx.config,
    mailer: ctx.services.mailer,
    log: { warn: () => {}, error: (e: unknown) => void errors.push(e) },
  });
  const schedule = subs.get(run.subId)!.schedule as string;
  expect(stripe.trail(from, run.id, run.sessionId, run.subId, old, schedule)).toEqual([
    "POST subscription_items",
    ...read(run),
    `POST subscription_schedules/${old}/release`,
    read(run)[1],
    "POST subscription_schedules",
    `POST subscription_schedules/${schedule}`,
    read(run)[1],
  ]);
  expect(
    stripe.since(from).find((c) => c.path === "subscription_items" && c.form.subscription === run.subId)!.key,
  ).toBe(`addon-item-${node}`);
  expect(errors.filter((e) => (e as { subscriptionAddon?: string }).subscriptionAddon === node)).toEqual([]);
  const form = stripe.since(from).find((c) => c.path === `subscription_schedules/${schedule}`)!.form;
  expect(Object.fromEntries(Object.entries(form).filter(([k]) => k.startsWith("phases[1][items][1]")))).toEqual({
    ...nodePrice("phases[1][items][1]", NODE_MONTH, "month"),
    "phases[1][items][1][metadata][academy_addon_item]": node,
  });
  const item = subs.get(run.subId)!.items.data.find((i: Obj) => i.metadata?.academy_addon_item === node);
  expect(await addonRow(node)).toMatchObject({ status: "active", stripeItemId: item.id });
  expect(await kit.row(run.id)).toMatchObject({
    plan: "business",
    extraPacks: 1,
    scheduleId: schedule,
    pendingChange: { plan: "business", extraPacks: 0, amountCents: 2000, addonUnits: { [node]: NODE_MONTH } },
  });
});
