/**
 * Shared by the pinning tests of billing/subscriptions.ts (subscriptions-pin-*.test.ts): the organisation plan
 * fixtures' Stripe double behind a recorder that keeps every call in order (method, path, form, idempotency key),
 * lets a test answer a call itself and answers 404 for objects the double doesn't hold; a running plan, and the
 * rows a Checkout books.
 */
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { expect } from "vitest";
import type { AuthResponse, PricingPlanKey } from "@academy/contracts";
import { refreshOrg, type OrgDeps, type OrgSubRow } from "../src/billing/subscriptions.js";
import { signup, type TestContext } from "./helpers.js";
import { sessionOf, type Obj, type planFixtures } from "./organisation-plans-fixtures.js";

type Fixtures = ReturnType<typeof planFixtures>;

/** One request the code sent to Stripe: its method, the path after /v1/, its form (or query) and idempotency key. */
export interface StripeCall {
  method: string;
  path: string;
  form: Record<string, string>;
  key: string | null;
}
/** A test's own answer to a call (status and body), given instead of the double's. */
export type Answer = [number, Obj];
/** What a test does with a call before the double sees it: answers it, or lets it through with undefined. */
export type Intercept = (c: StripeCall) => Answer | undefined | Promise<Answer | undefined>;

/** Stripe's answer for an object it doesn't know. */
const missing = (path: string): Answer => [
  404,
  { error: { type: "invalid_request_error", code: "resource_missing", message: `no such object: ${path}` } },
];

/**
 * Whether the double holds the object a call names. The double throws on an unknown one; other test files'
 * rows (a sweep reads every due row of the worker's database) name objects of their own doubles.
 */
function known(f: Fixtures, c: StripeCall): boolean {
  const id = (re: RegExp) => re.exec(c.path)?.[1];
  const session = id(/^checkout\/sessions\/([^/]+)/);
  if (session !== undefined) return f.sessions.has(session);
  const sub = id(/^subscriptions\/([^/]+)$/);
  if (sub !== undefined) return f.subs.has(sub);
  const schedule = id(/^subscription_schedules\/([^/]+)/);
  if (schedule !== undefined) return f.schedules.has(schedule);
  const invoice = id(/^invoices\/([^/]+)\//);
  if (invoice !== undefined) return f.invoices.has(invoice);
  if (c.path === "subscription_items" && c.method === "POST") return f.subs.has(c.form.subscription ?? "");
  if (c.path === "subscription_schedules") return f.subs.has(c.form.from_subscription ?? "");
  if (c.path === "invoiceitems") return f.invoices.has(c.form.invoice ?? "");
  return true;
}

function send(res: ServerResponse, [status, data]: Answer) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

/** "METHOD path" of a call, the form the tests compare call orders in. */
export const line = (c: StripeCall) => `${c.method} ${c.path}`;

/**
 * The fixtures' double behind a recorder. Listen to `server`; `calls` holds every request in the order it
 * arrived. A subscription deleted at once ends as `canceled`, as at Stripe (the double leaves it as it was).
 */
export function recordingStripe(f: Fixtures) {
  const calls: StripeCall[] = [];
  let intercept: Intercept | null = null;
  const inner = f.fakeStripe().listeners("request")[0] as RequestListener;
  async function answer(req: IncomingMessage, res: ServerResponse, body: Buffer) {
    const [pathname = "", query = ""] = (req.url ?? "").split("?");
    const method = req.method ?? "GET";
    const key = req.headers["idempotency-key"];
    const c: StripeCall = {
      method,
      path: pathname.replace(/^\/v1\//, ""),
      form: Object.fromEntries(new URLSearchParams(method === "GET" || method === "DELETE" ? query : body.toString())),
      key: typeof key === "string" ? key : null,
    };
    calls.push(c);
    const given = intercept ? await intercept(c) : undefined;
    if (given) return send(res, given);
    if (!known(f, c)) return send(res, missing(c.path));
    const deleted = /^subscriptions\/([^/]+)$/.exec(c.path);
    if (method === "DELETE" && deleted) f.subs.get(deleted[1]!)!.status = "canceled";
    // The body was read here: the double reads it again from a stream of its own.
    const replay = Object.assign(Readable.from(body.length ? [body] : []), {
      method,
      url: req.url,
      headers: req.headers,
    });
    inner(replay as unknown as IncomingMessage, res);
  }
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      answer(req, res, Buffer.concat(chunks)).catch((err: unknown) =>
        send(res, [500, { error: { type: "api_error", message: String(err) } }]),
      );
    });
  });
  /** The calls since `from`, without the account and the products (read once per key, two of them at a time). */
  const since = (from: number) =>
    calls.slice(from).filter((c) => c.path !== "account" && !c.path.startsWith("products"));
  return {
    server,
    calls,
    since,
    /** Where the next step's calls start. */
    mark: () => calls.length,
    /** Sets the test's own answers (null: the double answers everything again). */
    answerWith(i: Intercept | null) {
      intercept = i;
    },
    /** The calls since `from` as "METHOD path"; with ids, only those naming one of them in the path or the form. */
    trail(from: number, ...ids: string[]) {
      return since(from)
        .filter((c) => !ids.length || ids.some((id) => c.path.includes(id) || Object.values(c.form).includes(id)))
        .map(line);
    },
  };
}

/** The error a call ends with; a call that succeeds fails the test. */
export async function failure(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (err) {
    return err;
  }
  throw new Error("the call succeeded, a failure was expected");
}

/** An organisation's plan as the tests hold it: the organisation, the row, its Checkout and its subscription. */
export interface Running {
  org: AuthResponse & { slug: string };
  id: string;
  sessionId: string;
  subId: string;
}

/** A row as stored, with the sync columns the row type leaves out. */
export type StoredRow = OrgSubRow & { syncError: boolean; syncedAt: Date };

/** A plan choice as the checkout route takes it. */
export interface Choice {
  plan: PricingPlanKey;
  interval: "month" | "year";
  extraPacks?: number;
}

/** The pieces every pin file uses: the code's own dependencies, a row as stored, a plan bought and running. */
export function pinKit(ctx: () => TestContext, f: Fixtures) {
  const deps = (): OrgDeps => ({ sql: ctx().services.sql, config: ctx().config });
  const row = async (id: string) =>
    (await ctx().services.sql<StoredRow[]>`select * from organisation_subscriptions where id = ${id}`)[0]!;
  /** A Checkout started through the route: the row waiting for it and its session. */
  async function started(choice: Choice, org?: AuthResponse & { slug: string }) {
    const owner = org ?? (await signup(ctx().app));
    const r = await f.call(owner, "POST", "/v1/admin/plan/checkout", { ...choice });
    expect(r.statusCode, r.body).toBe(200);
    const url = r.json().url as string;
    const sessionId = sessionOf(url);
    const [made] = await ctx().services.sql<
      { id: string }[]
    >`select id from organisation_subscriptions where checkout_id = ${sessionId}`;
    return { org: owner, id: made!.id, sessionId, url };
  }
  /** A plan bought by a new organisation, paid at the double and read back once. */
  async function running(choice: Choice): Promise<Running> {
    const { org, id, sessionId } = await started(choice);
    const subId = f.complete(sessionId);
    await refreshOrg(deps(), id);
    return { org, id, sessionId, subId };
  }
  /** A lab node on a running plan, `active` or `ending`: its row and its item at the double, priced per term. */
  async function addonItem(run: Running, unitCents: number, interval: "month" | "year", status = "active") {
    const sql = ctx().services.sql;
    const [r] = await sql<{ id: string }[]>`insert into organisation_subscription_addons
      (tenant_id, subscription_id, addon, status, unit_cents, interval, active_from)
      values (${run.org.user.tenantId}, ${run.id}, 'lab_node', ${status}, ${unitCents}, ${interval}, now())
      returning id`;
    const item = `si_pin_${r!.id}`;
    await sql`update organisation_subscription_addons set stripe_item_id = ${item} where id = ${r!.id}`;
    f.subs.get(run.subId)!.items.data.push({
      id: item,
      quantity: 1,
      price: { unit_amount: unitCents, currency: "eur", product: "academy_addon_lab_node", recurring: { interval } },
      metadata: { academy_addon_item: r!.id },
    });
    return r!.id;
  }
  /** The person startOrgCheckout takes: an organisation's owner. */
  const who = (org: AuthResponse) => ({
    tenantId: org.user.tenantId,
    accountId: null,
    userId: org.user.id,
    email: org.user.email,
    locale: null,
  });
  /** The lab nodes booked with a row, as plain objects. */
  const addonRows = async (subscriptionId: string) =>
    (
      await ctx().services.sql<
        { addon: string; status: string; unitCents: number; interval: string; endedAt: Date | null }[]
      >`
        select addon, status, unit_cents, interval, ended_at from organisation_subscription_addons
        where subscription_id = ${subscriptionId}`
    ).map((r) => ({ ...r }));
  /** The organisation's add-on orders, oldest first, as plain objects. */
  const orders = async (tenantId: string) =>
    (
      await ctx().services.sql<Record<string, unknown>[]>`select addon, quantity, amount_cents, currency, status,
        checkout_id, stripe_account, stripe_live from organisation_addon_orders where tenant_id = ${tenantId}
        order by created_at`
    ).map((r) => ({ ...r }));
  /** The voucher redemptions recorded for a row, as plain objects. */
  const redemptions = async (targetId: string) =>
    (
      await ctx().services.sql<{ discountCents: number | null; way: string }[]>`select discount_cents, way
        from platform_voucher_redemptions where kind = 'organisation_plan' and target_id = ${targetId}`
    ).map((r) => ({ ...r }));
  return { deps, row, started, running, addonItem, who, addonRows, orders, redemptions };
}
