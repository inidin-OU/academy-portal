import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for plans of deleted organisations and the sweep (sweepOrgSubscriptions and reconcileOrg in
 * billing/subscriptions.ts): an open Checkout expired, a running subscription released then deleted, erasing before
 * cancelling and the portal, which rows the sweep reads and in which order. A deleted organisation leaves its
 * rows with tenant_id null (on delete set null): the tests set that directly. Helpers in subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { refreshOrg, sweepOrgSubscriptions } from "../src/billing/subscriptions.js";
import { StripeError } from "../src/payments/stripe.js";
import { type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type PlanRow } from "./organisation-plans-fixtures.js";
import { pinKit, recordingStripe, type Running } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  400_000,
);
const { sessions, subs, schedules, setPlans } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_erase",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.server.address() as AddressInfo).port}`,
      automaticTax: false,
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
  // Other suites share the database: the seeded, unpublished pricing comes back.
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

/** What the sweep logged, and the log it writes to. */
const logged: [unknown, string][] = [];
const log = { error: (obj: unknown, msg: string) => void logged.push([obj, msg]) };
/**
 * The organisation is deleted: its rows keep no tenant. The row comes first in the sweep (the oldest sync among
 * rows without a tenant): rows of other test files in the worker's database may be due as well.
 */
async function erase(id: string) {
  const sql = ctx.services.sql;
  await sql`update organisation_subscriptions set tenant_id = null, synced_at = '2000-01-01' where id = ${id}`;
  await sql`update organisation_subscription_addons set tenant_id = null where subscription_id = ${id}`;
}
/** A lab node booked with a row and not yet set up. */
const requestedNode = async (tenantId: string, subscriptionId: string) => {
  const [r] = await ctx.services.sql<{ id: string }[]>`insert into organisation_subscription_addons
    (tenant_id, subscription_id, addon, status, unit_cents, interval)
    values (${tenantId}, ${subscriptionId}, 'lab_node', 'requested', 250, 'month') returning id`;
  return r!.id;
};
const nodes = async (subscriptionId: string) =>
  (
    await ctx.services.sql<{ status: string; endedAt: Date | null }[]>`select status, ended_at
      from organisation_subscription_addons where subscription_id = ${subscriptionId}`
  ).map((r) => ({ ...r }));

it("without the platform's Stripe account the sweep does nothing", async () => {
  const from = stripe.calls.length;
  await sweepOrgSubscriptions({ sql: ctx.services.sql, config: { ...ctx.config, stripe: null } }, log);
  expect(stripe.calls.slice(from)).toEqual([]);
  expect(logged).toEqual([]);
});

it("a deleted organisation's open Checkout: expired at Stripe by the sweep, row expired, node ended", async () => {
  const waiting = await kit.started({ plan: "business", interval: "month" });
  await requestedNode(waiting.org.user.tenantId, waiting.id);
  await erase(waiting.id);
  const from = stripe.mark();
  await sweepOrgSubscriptions(kit.deps(), log);
  expect(stripe.trail(from, waiting.sessionId)).toEqual([
    `GET checkout/sessions/${waiting.sessionId}`,
    `POST checkout/sessions/${waiting.sessionId}/expire`,
  ]);
  const expire = stripe.since(from).find((c) => c.path.endsWith("/expire") && c.path.includes(waiting.sessionId))!;
  expect([expire.key, expire.form]).toEqual([`expire-org-${waiting.id}`, {}]);
  expect(sessions.get(waiting.sessionId)!.status).toBe("expired");
  const row = await kit.row(waiting.id);
  expect(row).toMatchObject({
    tenantId: null,
    status: "expired",
    checkoutUrl: null,
    subscriptionId: null,
    customerId: null,
    syncError: false,
  });
  expect(row.checkoutRequest).toEqual({});
  expect(await nodes(waiting.id)).toMatchObject([{ status: "ended" }]);
  expect(logged.filter(([o]) => (o as { orgSubscription?: string }).orgSubscription === waiting.id)).toEqual([]);
});

it("a deleted organisation's running plan: waiting change released, subscription deleted, all ended", async () => {
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  await kit.addonItem(run, 250, "month");
  // A smaller plan waits for the next term, the lab node along with it.
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "month", extraPacks: 0 } });
  const schedule = subs.get(run.subId)!.schedule as string;
  expect((await kit.row(run.id)).scheduleId).toBe(schedule);
  await erase(run.id);
  const from = stripe.mark();
  await sweepOrgSubscriptions(kit.deps(), log);
  expect(stripe.trail(from, run.sessionId, run.subId, schedule)).toEqual([
    `GET checkout/sessions/${run.sessionId}`,
    `GET subscriptions/${run.subId}`,
    `POST subscription_schedules/${schedule}/release`,
    `GET subscriptions/${run.subId}`,
    `DELETE subscriptions/${run.subId}`,
    `GET subscriptions/${run.subId}`,
  ]);
  expect(stripe.since(from).filter((c) => c.method !== "GET" && c.path.includes(run.subId))).toMatchObject([
    { key: null, form: {} },
  ]);
  expect(schedules.get(schedule)!.status).toBe("released");
  expect(await kit.row(run.id)).toMatchObject({
    tenantId: null,
    status: "ended",
    subscriptionStatus: "canceled",
    pendingChange: null,
    scheduleId: null,
    cancelAtPeriodEnd: false,
    plan: "business",
    extraPacks: 1,
    syncError: false,
  });
  const rows = await nodes(run.id);
  expect(rows).toMatchObject([{ status: "ended" }]);
  expect(rows[0]!.endedAt).not.toBeNull();
});

it("erasing comes before cancelling and the portal: deleted, no portal, no address", async () => {
  const run = await kit.running({ plan: "pro", interval: "month" });
  await erase(run.id);
  const from = stripe.mark();
  expect(await refreshOrg(kit.deps(), run.id, { cancel: true, portal: true })).toEqual({ url: null });
  expect(stripe.trail(from)).toEqual([
    `GET checkout/sessions/${run.sessionId}`,
    `GET subscriptions/${run.subId}`,
    `DELETE subscriptions/${run.subId}`,
    `GET subscriptions/${run.subId}`,
  ]);
  expect(await kit.row(run.id)).toMatchObject({ status: "ended", subscriptionStatus: "canceled" });
});

it("erasing comes before resuming, withdrawing and a change: released and deleted, nothing else", async () => {
  const run = await kit.running({ plan: "business", interval: "month", extraPacks: 1 });
  await refreshOrg(kit.deps(), run.id, { change: { plan: "business", interval: "month", extraPacks: 0 } });
  const sub = subs.get(run.subId)!,
    schedule = sub.schedule as string;
  // Cancelled at the period's end as well: resuming would apply, and so would withdrawing the waiting change.
  Object.assign(sub, { cancel_at_period_end: true, cancel_at: sub.current_period_end });
  await erase(run.id);
  const from = stripe.mark();
  const opts = {
    resume: true,
    withdrawChange: true,
    change: { plan: "enterprise" as const, interval: "month" as const, extraPacks: 1 },
  };
  expect(await refreshOrg(kit.deps(), run.id, opts)).toEqual({ url: null });
  expect(stripe.trail(from)).toEqual([
    `GET checkout/sessions/${run.sessionId}`,
    `GET subscriptions/${run.subId}`,
    `POST subscription_schedules/${schedule}/release`,
    `GET subscriptions/${run.subId}`,
    `DELETE subscriptions/${run.subId}`,
    `GET subscriptions/${run.subId}`,
  ]);
  expect(await kit.row(run.id)).toMatchObject({
    status: "ended",
    plan: "business",
    extraPacks: 1,
    cancelAtPeriodEnd: true,
    pendingChange: null,
    scheduleId: null,
  });
});

it("a deleted organisation's subscription that Stripe already ended: read only, the row ended", async () => {
  const run = await kit.running({ plan: "pro", interval: "month" });
  subs.get(run.subId)!.status = "canceled";
  await erase(run.id);
  const from = stripe.mark();
  expect(await refreshOrg(kit.deps(), run.id)).toEqual({ url: null });
  expect(stripe.trail(from)).toEqual([`GET checkout/sessions/${run.sessionId}`, `GET subscriptions/${run.subId}`]);
  expect(await kit.row(run.id)).toMatchObject({ status: "ended", subscriptionStatus: "canceled", tenantId: null });
});

it("the sweep: deleted organisations first, then rows unread for ten minutes; a failure logged", async () => {
  const sql = ctx.services.sql;
  const broken: Running = await kit.running({ plan: "pro", interval: "month" });
  const stale = await kit.running({ plan: "pro", interval: "month" });
  const fresh = await kit.running({ plan: "pro", interval: "month" });
  await erase(broken.id);
  sessions.get(broken.sessionId)!.metadata.academy_org_plan = stale.id;
  await sql`update organisation_subscriptions set synced_at = '2000-01-01' where id = ${stale.id}`;
  await sql`update organisation_subscriptions set synced_at = now() - interval '9 minutes' where id = ${fresh.id}`;
  const from = stripe.mark(),
    seen = logged.length;
  // The sweep reads at most 30 rows: this assumes fewer than 29 unfinished rows without a tenant from other test
  // files in the worker's database come before these (all of them sorted by their last sync, these from 2000).
  await sweepOrgSubscriptions(kit.deps(), log);
  const trail = stripe.trail(from);
  const at = (s: string) => trail.indexOf(`GET checkout/sessions/${s}`);
  expect(at(broken.sessionId)).toBeGreaterThanOrEqual(0);
  expect(at(stale.sessionId)).toBeGreaterThan(at(broken.sessionId));
  expect(stripe.trail(from, stale.sessionId, stale.subId)).toEqual([
    `GET checkout/sessions/${stale.sessionId}`,
    `GET subscriptions/${stale.subId}`,
  ]);
  expect(stripe.trail(from, fresh.sessionId, fresh.subId)).toEqual([]);
  const mine = logged.slice(seen).filter(([o]) => (o as { orgSubscription?: string }).orgSubscription === broken.id);
  expect(mine).toHaveLength(1);
  expect(mine[0]![1]).toBe("organisation plan reconciliation failed");
  const err = (mine[0]![0] as { err: unknown }).err;
  expect(err).toBeInstanceOf(StripeError);
  expect(err).toMatchObject({ status: 502, message: "Checkout binding mismatch" });
  expect(await kit.row(broken.id)).toMatchObject({ status: "active", syncError: true, tenantId: null });
  expect((await kit.row(stale.id)).syncedAt.getTime()).toBeGreaterThan(Date.parse("2000-01-02T00:00:00Z"));

  // Mended, the next sweep ends the deleted organisation's plan.
  sessions.get(broken.sessionId)!.metadata.academy_org_plan = broken.id;
  await sweepOrgSubscriptions(kit.deps(), log);
  expect(await kit.row(broken.id)).toMatchObject({ status: "ended", syncError: false });
});
