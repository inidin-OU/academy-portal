/**
 * Shared by the pinning tests of commerce/offers-mollie.ts (offers-pin-mollie-*.test.ts), which hold its behaviour
 * before reconcileMolliePurchase is split into parts: the Mollie double of marketplace-mollie-offers.test.ts behind a
 * recorder of every API request in order (with a test's own answers where it needs them), an organisation selling a
 * bundle, a monthly and a yearly offer with its own connected Mollie account, purchases started through the real
 * checkout, and readers for the rows a reconciliation leaves.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthResponse } from "@academy/contracts";
import { MOLLIE_SCOPES, mollieKeyHint } from "../src/payments/mollie.js";
import { reconcileMolliePurchase } from "../src/modules/commerce/offers-mollie.js";
import type { PurchaseRow } from "../src/modules/commerce/offers.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  setMarketplace,
  signup,
  type TestContext,
} from "./helpers.js";
import { depsOf, onPurchase } from "./offers-pin-trace.js";

/** A JSON object as Mollie sends it and the double keeps it. */
export type Obj = Record<string, unknown>;

/** One request the code sent to Mollie: method, path after /v2/ without its query, the query, JSON body, key, token. */
export interface MollieCall {
  method: string;
  path: string;
  query: Record<string, string>;
  body: Obj | null;
  key: string | null;
  token: string;
}
/** A test's own answer to a call (status and body), given instead of the double's. */
export type Answer = [number, Obj];
/** What a test does with a call before the double sees it: answers it, or lets it through with undefined. */
export type Intercept = (c: MollieCall) => Answer | undefined;
/** "METHOD path" of a call, the form the tests compare call orders in. */
export const line = (c: MollieCall) => `${c.method} ${c.path}`;

/** Every offer's price in cents (20 €): the bundle's, the monthly and the yearly subscription's. */
export const PRICE = 2000;
/** An amount as Mollie writes it: the currency in capitals and the value as a string with two decimals. */
export const eur = (value: string) => ({ currency: "EUR", value });
/** The offers the organisation sells, by their interval. */
export type Interval = "once" | "month" | "year";
/** The web app's address the test app runs with: the return URL of every checkout starts with it. */
export const WEB = "https://academy.example.com";
/** One day in milliseconds, for dates the tests set back. */
export const DAY_MS = 86_400_000;

/** The heads (headOf in offers-pin-trace.ts) of the statements reconcileMolliePurchase runs on the offer tables. */
export const STATEMENT = {
  offer: "select * from course_offers where id = $",
  openFree: "update course_offer_purchases set checkout_id = $, checkout_url = $ wh",
  payment: "insert into course_offer_payments (tenant_id,purchase_id,provider_id,p",
  subscription: "update course_offer_purchases set subscription_id = $ where id = $",
  paid: "select max(period_end) as until, count(*)::int as n from course_offer_",
  store: "update course_offer_purchases set status = $, subscription_id = $, cus",
} as const;

/** One course_offer_payments row as the pins compare it. */
export interface PaymentRow {
  providerId: string;
  paymentIntentId: string | null;
  amountCents: number;
  currency: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  paidAt: Date;
  refunded: boolean;
  documentUrl: string | null;
}

const PLATFORM_KEY = "test_platformKey1234567890abcdef";
const APP = { clientId: "app_academyTest123", clientSecret: "secret_academy_app_1234567890" };
const IP = "198.51.100.93";

/** The first row of a result; a missing one ends the test with what was looked for. */
function one<T>(rows: readonly T[], what: string): T {
  const [r] = rows;
  if (r === undefined) throw new Error(`${what} not found`);
  return r;
}

/**
 * The double, the organisation and the helpers for one test file; `org` names its Mollie organisation (`org_<org>`)
 * and access token (`access_<org>`). Call `setUp` in beforeAll and `tearDown` in afterAll.
 */
export function mollieKit(org: string) {
  const payments = new Map<string, Obj>();
  const subscriptions = new Map<string, Obj>();
  const subscriptionPayments = new Map<string, Obj[]>();
  const calls: MollieCall[] = [];
  const offers: Record<Interval, string> = { once: "", month: "", year: "" };
  let intercept: Intercept | null = null;
  let n = 0;
  let server: Server | undefined;
  let context: TestContext | undefined;
  let seller: (AuthResponse & { slug: string }) | undefined;
  const ctx = () => one(context ? [context] : [], "test app (setUp)");
  const owner = () => one(seller ? [seller] : [], "organisation (setUp)");

  const send = (res: ServerResponse, [status, data]: Answer) => {
    res.writeHead(status, { "content-type": "application/hal+json" });
    res.end(JSON.stringify(data));
  };

  // OAuth: the code names the organisation, code_<org> gives refresh_<org> and access_<org>, with every scope.
  function oauth(req: IncomingMessage, res: ServerResponse, raw: string) {
    if (req.headers.authorization !== `Basic ${Buffer.from(`${APP.clientId}:${APP.clientSecret}`).toString("base64")}`)
      return send(res, [401, { error: "invalid_client" }]);
    if (req.method === "DELETE") {
      res.writeHead(204);
      return res.end();
    }
    const form = new URLSearchParams(raw);
    const name =
      form.get("grant_type") === "authorization_code"
        ? (form.get("code") ?? "").replace(/^code_/, "")
        : (form.get("refresh_token") ?? "").replace(/^refresh_/, "");
    send(res, [
      200,
      {
        access_token: `access_${name}`,
        refresh_token: `refresh_${name}`,
        expires_in: 3600,
        token_type: "bearer",
        scope: MOLLIE_SCOPES.join(" "),
      },
    ]);
  }

  // Customers' subscriptions: listed, made active, read, their payments, a new amount, cancelled.
  function subscriptionCall(c: MollieCall): Answer | undefined {
    const m = /^customers\/(cst_\w+)\/subscriptions(?:\/(sub_\w+))?(\/payments)?$/.exec(c.path);
    if (!m) return undefined;
    const [, customerId, subId, list] = m;
    if (!subId && c.method === "GET")
      return [
        200,
        { _embedded: { subscriptions: [...subscriptions.values()].filter((x) => x.customerId === customerId) } },
      ];
    if (!subId && c.method === "POST") {
      const made: Obj = { id: `sub_${++n}`, customerId, status: "active", ...c.body };
      subscriptions.set(String(made.id), made);
      return [201, made];
    }
    const found = subscriptions.get(subId ?? "");
    if (!found || found.customerId !== customerId) return [404, { status: 404, detail: "No subscription exists" }];
    if (list) return [200, { _embedded: { payments: subscriptionPayments.get(subId ?? "") ?? [] } }];
    if (c.method === "PATCH") found.amount = c.body?.amount;
    if (c.method === "DELETE") found.status = "canceled";
    return [200, found];
  }

  function v2(c: MollieCall): Answer {
    if (c.path === "organizations/me")
      return [
        200,
        c.token === PLATFORM_KEY
          ? { id: "org_platform", name: "Platform B.V." }
          : { id: `org_${c.token.replace(/^access_/, "")}`, name: "Seller B.V." },
      ];
    if (c.path === "onboarding/me")
      return [200, { status: "completed", canReceivePayments: true, canReceiveSettlements: true }];
    if (c.path === "profiles") return [200, { _embedded: { profiles: [{ id: "pfl_seller", status: "verified" }] } }];
    if (c.path === "customers" && c.method === "POST") return [201, { id: `cst_${++n}` }];
    if (c.path === "payments" && c.method === "POST") {
      const b = c.body ?? {};
      const id = `tr_p${++n}`;
      const made: Obj = {
        id,
        status: "open",
        amount: b.amount,
        metadata: b.metadata,
        customerId: b.customerId,
        sequenceType: b.sequenceType ?? "oneoff",
        _links: { checkout: { href: `https://www.mollie.test/checkout/${id}` } },
      };
      payments.set(id, made);
      return [201, made];
    }
    const pay = /^payments\/(tr_[A-Za-z0-9]+)$/.exec(c.path);
    if (pay) {
      const p = payments.get(pay[1] ?? "");
      if (p && c.method === "DELETE") p.status = "canceled";
      return p ? [200, p] : [404, { status: 404, detail: "No payment exists with token" }];
    }
    return subscriptionCall(c) ?? [404, { status: 404, detail: "not in the double" }];
  }

  function handle(req: IncomingMessage, res: ServerResponse, raw: string) {
    const [pathname = "", search = ""] = (req.url ?? "").split("?");
    if (pathname === "/oauth2/tokens") return oauth(req, res, raw);
    const key = req.headers["idempotency-key"];
    const c: MollieCall = {
      method: req.method ?? "GET",
      path: pathname.replace(/^\/v2\//, ""),
      query: Object.fromEntries(new URLSearchParams(search)),
      body: raw ? (JSON.parse(raw) as Obj) : null,
      key: typeof key === "string" ? key : null,
      token: (req.headers.authorization ?? "").replace(/^Bearer /, ""),
    };
    calls.push(c);
    send(res, intercept?.(c) ?? v2(c));
  }

  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
    ctx().app.inject({ method, url, remoteAddress: IP, headers: bearer(u.token), ...(payload ? { payload } : {}) });
  const ok = (res: { statusCode: number; body: string }, status: number, what: string) => {
    if (res.statusCode !== status) throw new Error(`${what}: ${res.statusCode} ${res.body}`);
  };

  async function setUp() {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (d: Buffer) => (raw += d.toString()));
      req.on("end", () => handle(req, res, raw));
    });
    const listening = server;
    await new Promise<void>((r) => listening.listen(0, "127.0.0.1", r));
    context = await createTestApp({
      mollieApiUrl: `http://127.0.0.1:${(listening.address() as AddressInfo).port}`,
      mollieOauthUrl: "https://my.mollie.test",
      webUrl: WEB,
    });
    const { sql, kms, platformMollie, platformStripe } = context.services;
    // No Stripe: the organisation sells through its own Mollie account only (as marketplace-mollie-offers.test.ts).
    await sql`delete from platform_stripe`;
    await sql`delete from platform_mollie`;
    await platformStripe.refresh();
    await platformMollie.refresh();
    await sql`
      insert into platform_mollie (id, api_key, client_id, client_secret, key_hint, organization_id, organization_name, testmode)
      values (true, ${kms.sealSecret(PLATFORM_KEY)}, ${APP.clientId}, ${kms.sealSecret(APP.clientSecret)}, ${mollieKeyHint(PLATFORM_KEY)},
              'org_platform', 'Platform B.V.', true)`;
    await platformMollie.refresh();
    await sql`update platform_marketplace set enabled = false, allow_own = true, allow_marketplace = true, updated_at = now()`;
    seller = await signup(context.app);
    await publishOrganisation(context.app, seller);
    const { course } = await draftCourse(context.app, seller.token, "Mollie pin course");
    await call(seller, "POST", `/v1/courses/${course.id}/publish`);
    const settings = { listedPublicly: true, priceCents: 4900, currency: "eur", access: "restricted" };
    ok(await call(seller, "PATCH", `/v1/courses/${course.id}/settings`, settings), 200, "course settings");
    // Mollie's consent screen, then its redirect back with a code naming the organisation.
    const { url } = (await call(seller, "POST", "/v1/admin/marketplace/mollie/connect")).json() as { url: string };
    const state = new URL(url).searchParams.get("state") ?? "";
    const back = await context.app.inject({
      method: "GET",
      url: `/v1/payments/mollie/oauth?code=code_${org}&state=${encodeURIComponent(state)}`,
    });
    ok(back, 302, "mollie connection");
    ok(await call(seller, "PUT", "/v1/admin/payments/own-provider", { provider: "mollie" }), 200, "own provider");
    for (const interval of ["once", "month", "year"] as const) {
      const made = await call(seller, "POST", "/v1/admin/course-offers", {
        title: `Pin ${interval}`,
        summary: "",
        courseIds: [course.id],
        amountCents: PRICE,
        currency: "eur",
        interval,
      });
      ok(made, 201, `offer ${interval}`);
      offers[interval] = String(made.json().offer.id);
      const status = { status: "published" };
      ok(await call(seller, "PUT", `/v1/admin/course-offers/${offers[interval]}/status`, status), 200, "publish");
    }
  }

  async function tearDown() {
    if (context) {
      await context.services.sql`delete from platform_mollie`;
      await setMarketplace(context, { enabled: false });
      await context.services.sql`update platform_marketplace set providers = '{stripe,manual}', invoicing = 'stripe'`;
      await context.close();
    }
    server?.close();
  }

  /** The purchase row as it is in the database now. */
  const row = async (id: string) =>
    one(await ctx().services.sql<PurchaseRow[]>`select * from course_offer_purchases where id = ${id}`, "purchase");

  /** A new buyer (a student of the organisation) checks an offer out; the first payment is opened at the double. */
  async function checkout(interval: Interval, voucher?: string) {
    const buyer = await addUser(ctx().app, owner(), "student");
    const body = { waiver: true, waiverAcknowledged: true, ...(voucher ? { voucher } : {}) };
    const res = await call(buyer, "POST", `/v1/course-offers/${offers[interval]}/checkout`, body);
    ok(res, 200, "checkout");
    const purchaseId = String(res.json().purchaseId);
    const p = await row(purchaseId);
    return { purchaseId, checkoutId: p.checkoutId ?? "", customerId: p.customerId ?? "", buyer };
  }

  /** A bundle bought by a new buyer whose first payment could not be opened (Mollie answered 503): no checkout yet. */
  async function unopened() {
    const buyer = await addUser(ctx().app, owner(), "student");
    intercept = (c) =>
      c.method === "POST" && c.path === "payments" ? [503, { status: 503, detail: "down" }] : undefined;
    try {
      const body = { waiver: true, waiverAcknowledged: true };
      ok(await call(buyer, "POST", `/v1/course-offers/${offers.once}/checkout`, body), 502, "failing checkout");
    } finally {
      intercept = null;
    }
    const rows = await ctx().services.sql<{ id: string }[]>`
      select id from course_offer_purchases where offer_id = ${offers.once} and user_id = ${buyer.user.id}`;
    return { purchaseId: one(rows, "unopened purchase").id, buyer };
  }

  /** A voucher of the organisation for its offers (percentOff or amountOffCents with currency, and its duration). */
  async function voucher(body: Obj) {
    const res = await call(owner(), "POST", "/v1/admin/vouchers", { appliesTo: "offer", ...body });
    if (res.statusCode >= 300) throw new Error(`voucher: ${res.statusCode} ${res.body}`);
    return String(res.json().voucher.code);
  }

  /** The double's payment by its id, to change what Mollie says about it. */
  const payment = (id: string) =>
    one(
      [payments.get(id)].filter((x): x is Obj => x !== undefined),
      `payment ${id}`,
    );
  /** The double's subscription made for a purchase, found by its metadata. */
  const subscriptionOf = (purchaseId: string) =>
    one(
      [...subscriptions.values()].filter((x) => (x.metadata as Obj | undefined)?.academy_offer_purchase === purchaseId),
      `subscription of ${purchaseId}`,
    );

  return {
    setUp,
    tearDown,
    row,
    checkout,
    unopened,
    voucher,
    payment,
    subscriptionOf,
    subscriptions,
    subscriptionPayments,
    calls,
    /** The test app; only after setUp. */
    get ctx() {
      return ctx();
    },
    /** The organisation's id. */
    get tenantId() {
      return owner().user.tenantId;
    },
    /** The access token the code uses on the organisation's account. */
    token: `access_${org}`,
    /** The published offers' ids by interval. */
    offers,
    /** Marks a first payment paid at `paidAt`, with what else the test gives it (mandateId, refunds, an address). */
    pay(id: string, paidAt: Date, extra: Obj = {}) {
      Object.assign(payment(id), { status: "paid", paidAt: paidAt.toISOString(), ...extra });
    },
    /** A subscription the double holds already, as after an uncertain creation; returns its id. */
    addSubscription(fields: Obj) {
      const id = `sub_f${++n}`;
      subscriptions.set(id, { id, status: "active", ...fields });
      return id;
    },
    /** A payment of a subscription as Mollie lists it: paid now unless `extra` says else, created in `order`. */
    laterPayment(subscriptionId: string, order: number, extra: Obj = {}): Obj {
      return {
        id: `tr_l${++n}`,
        status: "paid",
        paidAt: new Date().toISOString(),
        amount: eur("20.00"),
        subscriptionId,
        createdAt: new Date(Date.UTC(2026, 0, 1) + order * 60_000).toISOString(),
        ...extra,
      };
    },
    /** Sets the test's own answers (null: the double answers everything again). */
    answerWith(i: Intercept | null) {
      intercept = i;
    },
    /** Where the next step's calls start. */
    mark: () => calls.length,
    /** The calls since `from` on payments, customers and subscriptions (not the connection's own reads). */
    trail: (from: number) =>
      calls.slice(from).filter((c) => c.path.startsWith("payments") || c.path.startsWith("customers")),
    /** Reconciles a purchase as the routes do, on its locked row, with the statements traced (offers-pin-trace.ts). */
    reconcile: (id: string, opts: { cancel?: boolean; portal?: boolean } = {}) =>
      onPurchase(ctx(), owner().user.tenantId, id, (tx, p) => reconcileMolliePurchase(tx, p, depsOf(ctx()), opts)),
    /** The purchase's payments, oldest first. */
    paymentsOf: async (id: string) => [
      ...(await ctx().services.sql<PaymentRow[]>`
        select provider_id, payment_intent_id, amount_cents, currency, period_start, period_end, paid_at, refunded, document_url
        from course_offer_payments where purchase_id = ${id} order by paid_at, provider_id`),
    ],
    /** Academy's invoices for the purchase's payments: who sold, the gross, the buyer, the payment's provider id. */
    invoicesOf: async (id: string) => [
      ...(await ctx().services.sql<Obj[]>`
        select i.seller, i.gross_cents, i.buyer_name, i.buyer_email, i.buyer_address, i.buyer_country, i.buyer_vat_id,
          x.provider_id
        from marketplace_invoices i join course_offer_payments x on x.id = i.offer_payment_id
        where x.purchase_id = ${id} order by x.paid_at`),
    ],
    /** The details of the purchase's 'course_offer.reconciled' audit entries, in order. */
    audits: async (id: string) =>
      (
        await ctx().services.sql<{ details: Obj }[]>`
          select details from audit_log where action = 'course_offer.reconciled'
            and target = ${`course-offer-purchase:${id}`} order by seq`
      ).map((r) => r.details),
    /** The buyer's name and email as the users table holds them. */
    userOf: async (userId: string) =>
      one(
        await ctx().services.sql<
          { name: string | null; email: string }[]
        >`select name, email from users where id = ${userId}`,
        "user",
      ),
  };
}
