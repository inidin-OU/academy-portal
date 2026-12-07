import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for startOrgCheckout (billing/subscriptions.ts) when another administrator's Checkout runs at the
 * same time: lost to it, and storing the session while the other one holds the organisation's lock. Also when
 * storing the session fails, and when the organisation is erased before it is stored. Recorder and helpers in
 * subscriptions-pin-stripe.ts.
 */
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { startOrgCheckout } from "../src/billing/subscriptions.js";
import type { Tx } from "../src/db/client.js";
import { HttpError } from "../src/errors.js";
import { signup, type TestContext } from "./helpers.js";
import { SECRET, planFixtures, type PlanRow } from "./organisation-plans-fixtures.js";
import { failure, line, pinKit, recordingStripe } from "./subscriptions-pin-stripe.js";

let ctx: TestContext, original: PlanRow[];
const f = planFixtures(
  () => ctx,
  () => original,
  800_000,
);
const { sessions, setPlans, voucher } = f;
const stripe = recordingStripe(f);
const kit = pinKit(() => ctx, f);
const { who, addonRows, orders, redemptions } = kit;
type Choice = Parameters<typeof startOrgCheckout>[2];
/** The plan with an add-on paid once and a lab node: everything a lost Checkout has to end. */
const booked: Choice = {
  plan: "business",
  interval: "month",
  extraPacks: 0,
  addons: [
    { addon: "factory_runs_25", quantity: 1 },
    { addon: "lab_node", quantity: 1 },
  ],
};

beforeAll(async () => {
  await new Promise<void>((r) => stripe.server.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      // Its own key: the API keeps the Stripe products it made per key for the whole process (ensureProduct).
      secretKey: "sk_test_org_pin_race",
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
  await ctx.services.sql`update organisation_addons set published = true where key in ('lab_node', 'factory_runs_25')`;
}, 120000);
afterEach(() => stripe.answerWith(null));
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished pricing and add-ons come back.
  await ctx.services.sql`update organisation_addons set published = false`;
  await setPlans();
  await ctx.close();
  stripe.server.close();
});

/**
 * Another Checkout's first transaction, opened while Stripe makes this one's session: it takes the organisation's
 * lock as a Checkout does (FOR NO KEY UPDATE) and keeps it until `release`, then takes its steps on this one's row
 * (`then`) and commits.
 */
function lockHolder(tenantId: string, then: (tx: Tx, rowId: string) => Promise<unknown> = async () => undefined) {
  const h: { pid?: number; done?: Promise<unknown>; release: () => void } = { release: () => undefined };
  const released = new Promise<void>((r) => (h.release = r));
  stripe.answerWith(async (c) => {
    if (c.path !== "checkout/sessions" || h.done) return undefined;
    let locked!: () => void;
    const held = new Promise<void>((r) => (locked = r));
    h.done = ctx.services.sql.begin(async (tx) => {
      await tx`select id from tenants where id = ${tenantId} for no key update`;
      h.pid = (await tx<{ pid: number }[]>`select pg_backend_pid() as pid`)[0]!.pid;
      locked();
      await released;
      await then(tx, c.form.client_reference_id!);
    });
    // A holder that fails before it holds the lock must not keep the double's answer waiting.
    void h.done.catch(() => locked());
    await held;
    return undefined;
  });
  return h;
}

/** A call's outcome without throwing, and whether it has one yet. */
function settle(p: Promise<string>) {
  const s: { settled: boolean; outcome?: Promise<{ url: string | null; err: unknown }> } = { settled: false };
  s.outcome = p
    .then(
      (url) => ({ url, err: null }),
      (err: unknown) => ({ url: null, err }),
    )
    .finally(() => {
      s.settled = true;
    });
  return s as { settled: boolean; outcome: Promise<{ url: string | null; err: unknown }> };
}

/** The connection waiting for the holder's lock, once one waits; null if none does within about five seconds. */
async function blocked(h: { pid?: number }, run: { settled: boolean }): Promise<number | null> {
  for (let i = 0; i < 250 && !run.settled; i++) {
    const [w] = await ctx.services.sql<{ pid: number }[]>`select pid from pg_stat_activity
      where datname = current_database() and ${h.pid ?? 0}::int = any(pg_blocking_pids(pid))`;
    if (w) return w.pid;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
}

it("loses a race to another administrator: the other Checkout stays, this one and its bookings end, 409", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const v = await voucher({ percentOff: 10, appliesTo: "organisation_plan", tenantId });
  // The other administrator starts theirs while Stripe opens this one.
  const race: { theirs?: Promise<string> } = {};
  stripe.answerWith(async (c) => {
    if (c.path !== "checkout/sessions" || race.theirs) return undefined;
    race.theirs = startOrgCheckout(kit.deps(), who(org), { plan: "business", interval: "month", extraPacks: 0 });
    await race.theirs;
    return undefined;
  });
  const from = stripe.mark();
  const err = await failure(startOrgCheckout(kit.deps(), who(org), booked, v.code));
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({
    statusCode: 409,
    code: "checkout_pending",
    message: "another administrator started a checkout for the plan a moment ago",
  });
  const calls = stripe.since(from);
  const lost = calls[1]!.form.client_reference_id!,
    won = calls[2]!.form.client_reference_id!;
  const wonRow = await kit.row(won);
  const lostSession = [...sessions.values()].find((s) => s.metadata.academy_org_plan === lost)!.id as string;
  expect(calls.map((c) => [line(c), c.key])).toEqual([
    ["POST coupons", expect.any(String)],
    ["POST checkout/sessions", `org-plan-${lost}`],
    ["POST checkout/sessions", `org-plan-${won}`],
    [`POST checkout/sessions/${lostSession}/expire`, `expire-org-${lost}`],
  ]);
  expect(await race.theirs).toBe(`https://checkout.stripe.test/${wonRow.checkoutId}`);
  expect(sessions.get(lostSession)!.status).toBe("expired");
  expect(sessions.get(wonRow.checkoutId!)!.status).toBe("open");
  expect(await kit.row(lost)).toMatchObject({ status: "expired", checkoutId: null, checkoutUrl: null });
  expect(wonRow).toMatchObject({ status: "pending" });
  // What the lost Checkout booked ends: its order paid once and its voucher redemption with the loss, its lab node
  // already with the other Checkout's first step. Every way a waiting row stops waiting ends its booked nodes in
  // the same step, so no lost Checkout still has one open; the loss ending them only stands guard.
  const nodes = await addonRows(lost);
  expect(nodes).toMatchObject([{ addon: "lab_node", status: "ended" }]);
  expect(nodes[0]!.endedAt).not.toBeNull();
  expect((await orders(tenantId)).map((o) => [o.addon, o.status, o.checkoutId])).toEqual([
    ["factory_runs_25", "expired", null],
  ]);
  expect(await redemptions(lost)).toEqual([]);
  // So the voucher is free again: the next Checkout takes it.
  const next = await startOrgCheckout(
    kit.deps(),
    who(org),
    { plan: "business", interval: "month", extraPacks: 0 },
    v.code,
  );
  expect(next).toMatch(/^https:\/\/checkout\.stripe\.test\//);
});

it("another checkout read this row before its session was stored: this one waits for it, then loses", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const v = await voucher({ percentOff: 10, appliesTo: "organisation_plan", tenantId });
  // The other Checkout read this row without a session; once it lets go, it ends the row and its booked nodes as
  // openCheckoutRows does.
  const h = lockHolder(tenantId, async (tx, id) => {
    await tx`update organisation_subscriptions set status = 'expired', checkout_url = null where id = ${id} and status = 'pending'`;
    await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where subscription_id = ${id} and status = 'requested'`;
  });
  const from = stripe.mark();
  const run = settle(startOrgCheckout(kit.deps(), who(org), booked, v.code));
  // Storing the session waits for the organisation's lock: it doesn't store it on the row the other one read.
  let waiting: number | null = null;
  try {
    waiting = await blocked(h, run);
  } finally {
    h.release();
    await h.done;
  }
  const { url, err } = await run.outcome;
  expect([waiting !== null, url]).toEqual([true, null]);
  expect(err).toMatchObject({ statusCode: 409, code: "checkout_pending" });
  const calls = stripe.since(from);
  const id = calls[1]!.form.client_reference_id!;
  const session = [...sessions.values()].find((s) => s.metadata.academy_org_plan === id)!.id as string;
  expect(calls.map((c) => [line(c), c.key])).toEqual([
    ["POST coupons", expect.any(String)],
    ["POST checkout/sessions", `org-plan-${id}`],
    [`POST checkout/sessions/${session}/expire`, `expire-org-${id}`],
  ]);
  expect(sessions.get(session)!.status).toBe("expired");
  expect(await kit.row(id)).toMatchObject({ status: "expired", checkoutId: null, checkoutUrl: null });
  expect(await addonRows(id)).toMatchObject([{ addon: "lab_node", status: "ended" }]);
  expect((await orders(tenantId)).map((o) => [o.addon, o.status, o.checkoutId])).toEqual([
    ["factory_runs_25", "expired", null],
  ]);
  expect(await redemptions(id)).toEqual([]);
});

it("storing the session fails: the session expired at Stripe, the bookings end, the error passed on", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const v = await voucher({ percentOff: 10, appliesTo: "organisation_plan", tenantId });
  const logged: unknown[] = [];
  const deps = { ...kit.deps(), log: { error: (obj: unknown) => void logged.push(obj) } };
  const h = lockHolder(tenantId);
  const from = stripe.mark();
  const run = settle(startOrgCheckout(deps, who(org), booked, v.code));
  // While the storing transaction waits for the organisation's lock, its statement is cancelled, as a deadlock or
  // a lost connection would end it.
  let cancelled = false,
    endedWhileHeld = false;
  try {
    const waiting = await blocked(h, run);
    cancelled =
      waiting !== null &&
      (await ctx.services.sql<{ ok: boolean }[]>`select pg_cancel_backend(${waiting}::int) as ok`)[0]!.ok;
    // Ending what it booked takes the organisation's row FOR KEY SHARE: it doesn't wait for the other Checkout.
    for (let i = 0; cancelled && i < 250 && !run.settled; i++) await new Promise((r) => setTimeout(r, 20));
    endedWhileHeld = run.settled;
  } finally {
    h.release();
    await h.done;
  }
  const { url, err } = await run.outcome;
  expect([cancelled, endedWhileHeld, url]).toEqual([true, true, null]);
  // The database's own error, as it was.
  expect(err).toMatchObject({ code: "57014" });
  const calls = stripe.since(from);
  const id = calls[1]!.form.client_reference_id!;
  const session = [...sessions.values()].find((s) => s.metadata.academy_org_plan === id)!.id as string;
  expect(calls.map((c) => [line(c), c.key])).toEqual([
    ["POST coupons", expect.any(String)],
    ["POST checkout/sessions", `org-plan-${id}`],
    [`POST checkout/sessions/${session}/expire`, `expire-org-${id}`],
  ]);
  expect(sessions.get(session)!.status).toBe("expired");
  expect(logged).toEqual([]);
  expect(await kit.row(id)).toMatchObject({ status: "expired", checkoutId: null, checkoutUrl: null });
  const nodes = await addonRows(id);
  expect(nodes).toMatchObject([{ addon: "lab_node", status: "ended" }]);
  expect(nodes[0]!.endedAt).not.toBeNull();
  expect((await orders(tenantId)).map((o) => [o.addon, o.status, o.checkoutId])).toEqual([
    ["factory_runs_25", "expired", null],
  ]);
  expect(await redemptions(id)).toEqual([]);
});

it("the organisation erased while Stripe makes the session: the session expired, what it booked ends, 404", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const sql = ctx.services.sql;
  const since = (await sql<{ since: Date }[]>`select now() as since`)[0]!.since;
  // The erasure commits while Stripe makes the session: the row keeps waiting, without its tenant.
  stripe.answerWith(async (c) => {
    if (c.path === "checkout/sessions") await sql`delete from tenants where id = ${tenantId}`;
    return undefined;
  });
  const from = stripe.mark();
  const err = await failure(startOrgCheckout(kit.deps(), who(org), booked));
  expect(err).toBeInstanceOf(HttpError);
  expect(err).toMatchObject({ statusCode: 404, code: "not_found", message: "organisation not found" });
  const calls = stripe.since(from);
  const id = calls[0]!.form.client_reference_id!;
  const session = [...sessions.values()].find((s) => s.metadata.academy_org_plan === id)!.id as string;
  expect(calls.map((c) => [line(c), c.key])).toEqual([
    ["POST checkout/sessions", `org-plan-${id}`],
    [`POST checkout/sessions/${session}/expire`, `expire-org-${id}`],
  ]);
  expect(sessions.get(session)!.status).toBe("expired");
  expect(await kit.row(id)).toMatchObject({ status: "expired", tenantId: null, checkoutId: null, checkoutUrl: null });
  expect(await addonRows(id)).toMatchObject([{ addon: "lab_node", status: "ended" }]);
  // Its order paid once, kept for the books without the organisation (this file's only one since).
  const kept = await sql<{ addon: string; status: string; checkoutId: string | null }[]>`select addon, status,
    checkout_id from organisation_addon_orders where tenant_id is null and created_at >= ${since}`;
  expect(kept.map((o) => [o.addon, o.status, o.checkoutId])).toEqual([["factory_runs_25", "expired", null]]);
});
