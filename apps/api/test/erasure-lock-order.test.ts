import { createPublicPlanTestApp } from "./public-fixtures.js";
/**
 * Pinning tests for the lock order of an organisation's erasure (ADR 0315, lock order): its transaction waits for
 * the tenant row a Checkout holds before it touches any billing row; ordering a lab node and adding a paid pack's
 * runs take the tenant row (FOR KEY SHARE) before their own rows, and so does an account's erasure before its
 * tickets; the add-on sweep passes over an erased organisation's paid onboarding; a deadlock in the erasure's
 * transaction is tried again from its start, and any other error is not.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { refreshAddonOrder, sweepAddonOrders } from "../src/billing/addon-orders.js";
import { eraseAccount } from "../src/compliance/erase.js";
import { orderLabNode } from "../src/billing/recurring-addons.js";
import { ticketRefs } from "../src/modules/tickets/console.js";
import { fileTicket } from "../src/modules/tickets/routes.js";
import { platformJobRunner, runPlatformJob, signup, type TestContext } from "./helpers.js";
import { erasureLockFixtures } from "./erasure-lock-fixtures.js";

let ctx: TestContext, labNodePublished: boolean;
const sql = () => ctx.services.sql;
/** The Checkout Sessions the Stripe double answers with, by id. */
const sessions = new Map<string, Record<string, unknown>>();
/** The paths the Stripe double was asked for, in order. */
const asked: string[] = [];
/** Stripe double: reads a Checkout Session back, nothing else. */
const stripe = createServer((req, res) => {
  asked.push(req.url ?? "");
  const id = /^\/v1\/checkout\/sessions\/([^/?]+)/.exec(req.url ?? "")?.[1];
  const s = id ? sessions.get(decodeURIComponent(id)) : undefined;
  res.writeHead(s ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(s ?? { error: { message: `not here: ${req.url}` } }));
});

beforeAll(async () => {
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    stripe: {
      secretKey: "sk_test_erasure_lock_order",
      webhookSecret: "whsec_erasure_lock_order",
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  });
  labNodePublished = (
    await sql()<{ published: boolean }[]>`select published from organisation_addons where key = 'lab_node'`
  )[0]!.published;
  await sql()`update organisation_addons set published = true where key = 'lab_node'`;
}, 120000);
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the add-on is published as it was.
  await sql()`update organisation_addons set published = ${labNodePublished} where key = 'lab_node'`;
  await ctx.close();
  stripe.close();
});

/**
 * Left, due and told twice (ADR 0315). The erasure 30 × 24 h after the export ends, as the schedule writes it
 * (organisation/erasure.ts).
 */
const due = (tenantId: string) => sql()`
  with departed as (
    insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
    values (${tenantId}, now() - interval '101 days', now() - interval '100 days',
        now() - interval '100 days' + interval '30 days', now() - interval '100 days' + interval '30 days' + interval '30 days') returning id, retrieve_until
  )
  insert into organisation_erasures (tenant_id, basis, source_id, export_ends_at, erase_at, first_notice_at, last_notice_at)
  select ${tenantId}, 'switch', id, retrieve_until, retrieve_until + interval '720 hours', now() - interval '35 days', now() - interval '8 days' from departed`;

/** The organisation's billing rows the erasure empties: a running plan, a lab node on it, an add-on asked for. */
async function billingRows(org: { user: { id: string; tenantId: string } }) {
  const tenantId = org.user.tenantId;
  const [who] = await sql()<{ accountId: string }[]>`select account_id from users where id = ${org.user.id}`;
  const [plan] = await sql()<{ id: string }[]>`insert into organisation_subscriptions
    (tenant_id, plan, interval, amount_cents, currency, status, subscription_id, checkout_url, checkout_request, created_by)
    values (${tenantId}, 'business', 'month', 49900, 'eur', 'active', ${`sub_lock_${randomUUID()}`},
      'https://checkout.stripe.test/cs_lock', ${sql().json({ email: "anna@firma.test" })}, ${who!.accountId}) returning id`;
  const [node] = await sql()<{ id: string }[]>`insert into organisation_subscription_addons
    (tenant_id, subscription_id, addon, status, unit_cents, interval, created_by)
    values (${tenantId}, ${plan!.id}, 'lab_node', 'requested', 250, 'month', ${org.user.id}) returning id`;
  const [order] = await sql()<{ id: string }[]>`insert into organisation_addon_orders
    (tenant_id, addon, quantity, status, message, created_by)
    values (${tenantId}, 'onboarding_team', 1, 'requested', 'Bitte Anna Muster anrufen', ${org.user.id}) returning id`;
  return { plan: plan!.id, node: node!.id, order: order!.id };
}

/** What the erasure leaves of those rows: kept for the books, without the organisation and without a person. */
async function leftOf(rows: { plan: string; node: string; order: string }) {
  const [plan] = await sql()`select tenant_id, checkout_url, checkout_request, created_by
    from organisation_subscriptions where id = ${rows.plan}`;
  const [node] =
    await sql()`select tenant_id, created_by from organisation_subscription_addons where id = ${rows.node}`;
  const [order] =
    await sql()`select tenant_id, message, created_by from organisation_addon_orders where id = ${rows.order}`;
  return { plan: { ...plan }, node: { ...node }, order: { ...order } };
}
const EMPTIED = {
  plan: { tenantId: null, checkoutUrl: null, checkoutRequest: {}, createdBy: null },
  node: { tenantId: null, createdBy: null },
  order: { tenantId: null, message: "", createdBy: null },
};

const { holdOrganisation, settle, waitingFor, free } = erasureLockFixtures(sql);

it("erasing waits for the organisation's lock a Checkout holds before it touches any billing row", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  await due(tenantId);
  const rows = await billingRows(org);
  const h = holdOrganisation(tenantId, "for no key update");
  const holder = await h.pid;
  const job = settle(runPlatformJob(ctx, platformJobRunner(ctx), "erase_organisation", { tenantId }));
  let waiting: string | null = null,
    untouched: boolean[] = [];
  try {
    waiting = await waitingFor(holder, job, 30);
    // While it waits, the erasure holds none of the organisation's billing rows.
    if (waiting)
      untouched = [
        await free("organisation_subscriptions", rows.plan),
        await free("organisation_subscription_addons", rows.node),
        await free("organisation_addon_orders", rows.order),
      ];
  } finally {
    h.release();
    await h.done;
  }
  expect(waiting).toMatch(/^select id from tenants where id = \$1 for update$/);
  expect(untouched).toEqual([true, true, true]);
  const { value: done, err } = await job.outcome;
  expect(err).toBeNull();
  expect(done!.status, done!.errorDetail ?? "").toBe("done");
  expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
  expect(await leftOf(rows)).toEqual(EMPTIED);
}, 120_000);

it("ordering a lab node takes the organisation's row before the plan's; erased meanwhile, it answers 404", async () => {
  const deps = () => ({ sql: sql(), config: ctx.config, mailer: ctx.services.mailer, log: { warn() {}, error() {} } });
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const { plan } = await billingRows(org);
  const h = holdOrganisation(tenantId, "for update");
  const holder = await h.pid;
  const run = settle(orderLabNode(deps(), { tenantId, userId: org.user.id }));
  let waiting: string | null = null,
    planFree: boolean | null = null;
  try {
    waiting = await waitingFor(holder, run);
    if (waiting) planFree = await free("organisation_subscriptions", plan);
  } finally {
    h.release();
    await h.done;
  }
  expect(waiting).toMatch(/^select id from tenants where id = \$1 for key share$/);
  expect(planFree).toBe(true);
  const { value: ordered, err } = await run.outcome;
  expect(err).toBeNull();
  expect(ordered).toMatchObject({ addon: "lab_node", status: "requested" });

  // Erased while the order waits for the organisation's row: refused as not found, nothing ordered.
  const other = await signup(ctx.app);
  const second = await billingRows(other);
  await sql()`delete from organisation_subscription_addons where subscription_id = ${second.plan}`;
  const gone = holdOrganisation(
    other.user.tenantId,
    "for update",
    (tx) => tx`delete from tenants where id = ${other.user.tenantId}`,
  );
  const goneHolder = await gone.pid;
  const late = settle(orderLabNode(deps(), { tenantId: other.user.tenantId, userId: other.user.id }));
  try {
    expect(await waitingFor(goneHolder, late)).toMatch(/for key share$/);
  } finally {
    gone.release();
    await gone.done;
  }
  expect((await late.outcome).err).toMatchObject({ statusCode: 404, code: "not_found" });
  expect(
    await sql()`select 1 from organisation_subscription_addons where subscription_id = ${second.plan}`,
  ).toHaveLength(0);
});

/** A pack of 25 runs waiting for Stripe, and its Checkout paid in the double. */
async function paidPack(tenantId: string | null) {
  const checkoutId = `cs_lock_${randomUUID()}`;
  const [order] = await sql()<{ id: string }[]>`insert into organisation_addon_orders
    (tenant_id, addon, quantity, amount_cents, currency, status, checkout_id)
    values (${tenantId}, 'factory_runs_25', 1, 500, 'eur', 'pending', ${checkoutId}) returning id`;
  sessions.set(checkoutId, {
    id: checkoutId,
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    metadata: { academy_addon_order: order!.id },
    amount_subtotal: 500,
    currency: "eur",
    payment_intent: "pi_lock",
    customer: "cus_lock",
  });
  return order!.id;
}
const packState = async (orderId: string) => ({
  status: (await sql()<{ status: string }[]>`select status from organisation_addon_orders where id = ${orderId}`)[0]!
    .status,
  runs: (await sql()<{ runs: number }[]>`select runs from organisation_run_credits where order_id = ${orderId}`).map(
    (c) => c.runs,
  ),
});

it("a paid pack takes the organisation's row before its order; erased meanwhile, it adds no runs", async () => {
  const warned: [unknown, string | undefined][] = [];
  const log = { warn: (o: unknown, m?: string) => void warned.push([o, m]), error() {} };
  const deps = () => ({ sql: sql(), config: ctx.config, mailer: ctx.services.mailer, log });
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  const orderId = await paidPack(tenantId);
  const h = holdOrganisation(tenantId, "for update");
  const holder = await h.pid;
  const run = settle(refreshAddonOrder(deps(), orderId));
  let waiting: string | null = null,
    orderFree: boolean | null = null;
  try {
    waiting = await waitingFor(holder, run);
    if (waiting) orderFree = await free("organisation_addon_orders", orderId);
  } finally {
    h.release();
    await h.done;
  }
  expect(waiting).toMatch(/^select id from tenants where id = \$1 for key share$/);
  expect(orderFree).toBe(true);
  expect((await run.outcome).err).toBeNull();
  expect(await packState(orderId)).toEqual({ status: "fulfilled", runs: [25] });

  expect(warned).toEqual([]);
  // Erased while the runs wait for the organisation's row: the order stays paid, no runs, no error, a warning.
  const other = (await signup(ctx.app)).user.tenantId;
  const lateOrder = await paidPack(other);
  const gone = holdOrganisation(other, "for update", (tx) => tx`delete from tenants where id = ${other}`);
  const goneHolder = await gone.pid;
  const late = settle(refreshAddonOrder(deps(), lateOrder));
  try {
    expect(await waitingFor(goneHolder, late)).toMatch(/for key share$/);
  } finally {
    gone.release();
    await gone.done;
  }
  expect((await late.outcome).err).toBeNull();
  expect(await packState(lateOrder)).toEqual({ status: "paid", runs: [] });
  // An order that already shows no organisation (erased before Stripe was read back): the same, without waiting.
  const orphan = await paidPack(null);
  expect((await settle(refreshAddonOrder(deps(), orphan)).outcome).err).toBeNull();
  expect(await packState(orphan)).toEqual({ status: "paid", runs: [] });
  const noRuns = "paid pack of an erased organisation: no runs added";
  expect(warned).toEqual([
    [{ addonOrder: lateOrder }, noRuns],
    [{ addonOrder: orphan }, noRuns],
  ]);
});

it("the add-on sweep passes over an erased organisation's paid onboarding, and reads a newer open order", async () => {
  const db = sql();
  // Oldest first, before any other test's rows: the erased organisation's paid onboarding (no tenant, no ticket),
  // then an open Checkout of an organisation that is still there.
  const erased = `cs_erased_${randomUUID()}`,
    open = `cs_open_${randomUUID()}`;
  await db`insert into organisation_addon_orders (tenant_id, addon, quantity, amount_cents, currency, status, checkout_id, created_at, paid_at)
    values (null, 'onboarding_team', 1, 49000, 'eur', 'paid', ${erased}, '2000-01-01', '2000-01-01')`;
  const [pending] = await db<{ id: string }[]>`insert into organisation_addon_orders
    (tenant_id, addon, quantity, amount_cents, currency, status, checkout_id, created_at)
    values (${(await signup(ctx.app)).user.tenantId}, 'factory_runs_25', 1, 500, 'eur', 'pending', ${open}, '2000-01-02')
    returning id`;
  sessions.set(open, {
    id: open,
    mode: "payment",
    status: "open",
    payment_status: "unpaid",
    metadata: { academy_addon_order: pending!.id },
  });
  const from = asked.length;
  await sweepAddonOrders({ sql: db, config: ctx.config, mailer: ctx.services.mailer, log: { warn() {}, error() {} } });
  const paths = asked.slice(from);
  expect(paths.filter((p) => p.includes(erased))).toEqual([]);
  expect(paths.filter((p) => p.includes(open))).toEqual([`/v1/checkout/sessions/${open}`]);
  const [read] = await db<
    { syncedAt: Date | null }[]
  >`select synced_at from organisation_addon_orders where id = ${pending!.id}`;
  expect(read!.syncedAt).not.toBeNull();
});

/**
 * Erases the account (unused) while a holder keeps the organisation's row FOR UPDATE: the statement it waited at,
 * whether the account row was free and its ticket still there meanwhile, and its outcome after the holder let go.
 */
async function eraseAccountHeld(tenantId: string, accountId: string, ticket: string) {
  const deps = {
    sql: sql(),
    store: ctx.services.store,
    erasureLogFile: ctx.config.erasureLogFile,
    log: { warn() {}, error() {} },
  };
  const h = holdOrganisation(tenantId, "for update");
  const holder = await h.pid;
  const run = settle(eraseAccount(deps, accountId, { ifUnused: true }));
  let waiting: string | null = null,
    accountFree = false,
    ticketThere = false;
  try {
    waiting = await waitingFor(holder, run);
    // While it waits it has taken nothing else: the account isn't locked, its ticket not erased.
    if (waiting) {
      accountFree = await free("accounts", accountId);
      ticketThere = ticket in (await ticketRefs(sql(), [ticket]));
    }
  } finally {
    h.release();
    await h.done;
  }
  return { waiting, accountFree, ticketThere, outcome: await run.outcome };
}

/** What an account's erasure that waited for the organisation did, and whether the account and its ticket went. */
async function accountErasure(tenantId: string, accountId: string, ticket: string) {
  const held = await eraseAccountHeld(tenantId, accountId, ticket);
  return {
    ...held,
    accountGone: (await sql()`select 1 from accounts where id = ${accountId}`).length === 0,
    ticketGone: !(ticket in (await ticketRefs(sql(), [ticket]))),
  };
}
/** It waited at the key share having taken nothing else, then did every step: the account and its ticket gone. */
const WAITED_THEN_ERASED = {
  waiting: expect.stringMatching(/^select id from tenants where id in \(.*\) order by id for key share$/s),
  accountFree: true,
  ticketThere: true,
  outcome: { value: true, err: null },
  accountGone: true,
  ticketGone: true,
};

it("an account's erasure takes the organisations of its plans before its tickets and the account", async () => {
  const tenantId = (await signup(ctx.app)).user.tenantId;
  // An account without memberships that ordered the organisation's plan and reported one of its tickets.
  const [account] = await sql()<{ id: string }[]>`insert into accounts (email, name, email_verified_at)
    values (${`leaver-${randomUUID()}@example.com`}, 'Lea Leaver', now()) returning id`;
  const accountId = account!.id;
  const [plan] = await sql()<{ id: string }[]>`insert into organisation_subscriptions
    (tenant_id, plan, interval, amount_cents, currency, status, created_by)
    values (${tenantId}, 'business', 'month', 49900, 'eur', 'pending', ${accountId}) returning id`;
  const ticket = await ticketOf(tenantId, accountId);
  expect(await accountErasure(tenantId, accountId, ticket)).toEqual(WAITED_THEN_ERASED);
  // The plan is kept without it.
  const [kept] = await sql()<
    { createdBy: string | null }[]
  >`select created_by from organisation_subscriptions where id = ${plan!.id}`;
  expect(kept).toEqual({ createdBy: null });
});

it.each(["tenant_id", "last_tenant_id"] as const)(
  "an account's erasure takes its own organisation (%s) before its tickets and the account",
  async (column) => {
    const tenantId = (await signup(ctx.app)).user.tenantId;
    // An account of the organisation (or last in it) that only reported one of its tickets: no plan, no payment.
    const email = `ticket-only-${randomUUID()}@example.com`;
    const [account] =
      column === "tenant_id"
        ? await sql()<{ id: string }[]>`insert into accounts (email, name, email_verified_at, tenant_id)
            values (${email}, 'Tia Ticket', now(), ${tenantId}) returning id`
        : await sql()<{ id: string }[]>`insert into accounts (email, name, email_verified_at, last_tenant_id)
            values (${email}, 'Tia Ticket', now(), ${tenantId}) returning id`;
    const ticket = await ticketOf(tenantId, account!.id);
    expect(await accountErasure(tenantId, account!.id, ticket)).toEqual(WAITED_THEN_ERASED);
  },
);

/**
 * Makes the erasure log's insert for this organisation fail with `sqlstate` the first time (the erasure's last step,
 * so the attempt did every step before it); `tries` counts the inserts.
 */
async function failFirstLogEntry(tenantId: string, sqlstate: string) {
  const name = `test_erasure_log_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  await sql().unsafe(`
    create sequence ${name};
    create function ${name}() returns trigger language plpgsql as $$
      begin
        if new.tenant_id = '${tenantId}' then
          if nextval('${name}') = 1 then raise exception 'refused for the test' using errcode = '${sqlstate}'; end if;
        end if;
        return new;
      end $$;
    create trigger ${name} before insert on erasure_log for each row execute function ${name}();
  `);
  return {
    tries: async () =>
      Number((await sql().unsafe(`select case when is_called then last_value else 0 end as n from ${name}`))[0]!.n),
    lift: () => sql().unsafe(`drop trigger ${name} on erasure_log; drop function ${name}(); drop sequence ${name};`),
  };
}

/** Runs the erasure job while the erasure log's first insert for the organisation fails; how often it was tried. */
async function eraseFailingOnce(tenantId: string, sqlstate: string, runner = platformJobRunner(ctx)) {
  const forced = await failFirstLogEntry(tenantId, sqlstate);
  try {
    const done = await runPlatformJob(ctx, runner, "erase_organisation", { tenantId });
    return { done, tries: await forced.tries() };
  } finally {
    await forced.lift();
  }
}

/** A ticket of the organisation in the platform's queue, reported by an account or by one of its users. */
const ticketOf = async (tenantId: string, reporterAccountId: string | null, reporterUserId: string | null = null) =>
  (
    await fileTicket(
      { sql: sql(), mailer: ctx.services.mailer, config: ctx.config, log: { warn() {} } },
      {
        tenantId,
        reporterAccountId,
        reporterUserId,
        reporterName: "Academy",
        queue: "platform",
        subject: "Lock order pin",
        category: "billing",
        priority: "normal",
        body: "A ticket the erasure takes along.",
        context: {},
      },
    )
  ).id;

it("a deadlock in the erasure's transaction: tried again from its start, every step done once", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  await due(tenantId);
  const rows = await billingRows(org);
  const ticket = await ticketOf(tenantId, null, org.user.id);
  const warned: [unknown, string | undefined][] = [];
  const runner = platformJobRunner(ctx, {
    log: { error: () => {}, warn: (o: unknown, m?: string) => void warned.push([o, m]) },
  });
  const { done, tries } = await eraseFailingOnce(tenantId, "40P01", runner);
  expect(done.status, done.errorDetail ?? "").toBe("done");
  expect(tries).toBe(2);
  // Told once, with the database's error; other warnings (a file not deleted) aren't this pin's.
  const retried = warned.filter(([, m]) => m === "organisation erasure's transaction tried again");
  expect(retried).toMatchObject([
    [{ err: { code: "40P01" }, tenant: tenantId }, "organisation erasure's transaction tried again"],
  ]);
  // Every step of the transaction done, once: the rows gone or emptied, the tickets erased, one entry in the log.
  expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
  expect(await sql()`select 1 from users where tenant_id = ${tenantId}`).toHaveLength(0);
  expect(await leftOf(rows)).toEqual(EMPTIED);
  expect(await ticketRefs(sql(), [ticket])).toEqual({});
  const log = await sql()<{ id: string }[]>`select id from erasure_log where tenant_id = ${tenantId}`;
  expect(log.map((e) => e.id)).toEqual([done.result!.erasureId]);
}, 120_000);

it("any other error in the erasure's transaction is not tried again: the job fails, the organisation stays", async () => {
  const org = await signup(ctx.app),
    tenantId = org.user.tenantId;
  await due(tenantId);
  const rows = await billingRows(org);
  const { done, tries } = await eraseFailingOnce(tenantId, "P0001");
  expect(done.status).toBe("failed");
  expect(tries).toBe(1);
  expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(1);
  expect(await sql()`select 1 from erasure_log where tenant_id = ${tenantId}`).toHaveLength(0);
  // The transaction rolled back: the billing rows are as they were.
  expect((await leftOf(rows)).order).toMatchObject({ tenantId, message: "Bitte Anna Muster anrufen" });
}, 120_000);
