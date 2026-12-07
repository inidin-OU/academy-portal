import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audienceOf, internalOnly, outsideOffer, refuseUnlessMaySell, requireExternalAudience } from "./audience.js";
import { termsAccepted } from "./contracts.js";

/*
 * What only an organisation with outside participants does (ADR 0485), checked in one place instead
 * of in each of the many routes: they are named here by address and get the check after their own
 * sign-in and rights checks, with the parsed request at hand.
 * - Writes under the sales administration (payments, marketplace, vouchers, course offers, tax
 *   rates): a GET still shows what there is, a DELETE still disconnects a provider.
 * - The checkout and invoice of a course, live session, mentoring package or course offer, which
 *   also need the organisation's accepted Terms, whichever way the money goes (ADR 0260).
 * - A new price or public listing on a course, live session or mentoring package, a course offer
 *   put on sale, trainers put on the page: what was set before stays (ADR 0485).
 */

type Check = (tx: Tx, req: FastifyRequest, sql: Sql) => Promise<void>;
type Priced = "courses" | "live_sessions" | "mentoring_packages";
const bodyOf = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
const idOf = (req: FastifyRequest) => (req.params as { id?: string }).id ?? "";
const price = (v: unknown) => (typeof v === "number" ? v : null);

/** The price and listing a row has now, to check only what a change adds. */
async function was(tx: Tx, table: Priced, id: string) {
  const listed =
    table === "courses" ? tx`listed_publicly` : table === "live_sessions" ? tx`visibility = 'public'` : tx`false`;
  const [row] = await tx<{ priceCents: number | null; listed: boolean }[]>`
    select price_cents, ${listed} as listed from ${tx(table)} where id = ${id}::uuid`;
  return row;
}

/** A change: a price that is new or different, a listing that was not there. */
async function change(tx: Tx, table: Priced, req: FastifyRequest, listing: boolean) {
  const b = bodyOf(req);
  const before = await was(tx, table, idOf(req));
  if (!before) return;
  await outsideOffer(tx, {
    price: "priceCents" in b && price(b.priceCents) !== before.priceCents ? price(b.priceCents) : null,
    public: listing && !before.listed,
  });
}

const SALES_ADMIN = /^\/v1\/admin\/(payments|marketplace|vouchers|course-offers|tax-rates)(\/|$)/;
const sales: Check = (tx) => requireExternalAudience(tx);
const checkout: Check = async (tx, req, sql) => {
  if ((await audienceOf(tx)) !== "external") throw internalOnly();
  if (!(await termsAccepted(sql, req.user.tid)))
    throw new HttpError(
      409,
      "terms_required",
      "this organisation can't sell until it has accepted the Terms for Organisations",
    );
};

const CHECKS: { methods: string[]; url: RegExp; check: Check }[] = [
  { methods: ["POST", "PUT", "PATCH"], url: SALES_ADMIN, check: sales },
  {
    methods: ["POST"],
    url: /^\/v1\/(courses|live-sessions|mentoring\/packages|course-offers)\/:id\/(checkout|invoice)$/,
    check: checkout,
  },
  {
    methods: ["PATCH"],
    url: /^\/v1\/courses\/:id\/settings$/,
    check: (tx, req) => change(tx, "courses", req, bodyOf(req).listedPublicly === true),
  },
  {
    methods: ["POST"],
    url: /^\/v1\/live-(sessions|series)$/,
    check: (tx, req) =>
      outsideOffer(tx, { price: price(bodyOf(req).priceCents), public: bodyOf(req).visibility === "public" }),
  },
  {
    methods: ["PATCH"],
    url: /^\/v1\/live-sessions\/:id$/,
    check: (tx, req) => change(tx, "live_sessions", req, bodyOf(req).visibility === "public"),
  },
  {
    methods: ["POST"],
    url: /^\/v1\/mentors\/me\/packages$/,
    check: (tx, req) => outsideOffer(tx, { price: price(bodyOf(req).priceCents) }),
  },
  {
    methods: ["PUT"],
    url: /^\/v1\/mentoring\/packages\/:id$/,
    check: (tx, req) => change(tx, "mentoring_packages", req, false),
  },
  {
    methods: ["PUT"],
    url: /^\/v1\/admin\/course-offers\/:id\/status$/,
    check: (tx, req) => (bodyOf(req).status === "published" ? refuseUnlessMaySell(tx) : Promise.resolve()),
  },
  {
    methods: ["PATCH"],
    url: /^\/v1\/admin\/organisation$/,
    check: async (tx, req) => {
      const trainers = bodyOf(req).trainerIds;
      if (Array.isArray(trainers) && trainers.length) await requireExternalAudience(tx);
    },
  },
];

const methodsOf = (m: string | string[]) => (Array.isArray(m) ? m : [m]).map((x) => x.toUpperCase());

/** The checks a route gets (exported for the test that lists them). */
export function checksFor(url: string, method: string | string[]): Check[] {
  const methods = methodsOf(method);
  return CHECKS.filter((c) => c.methods.some((m) => methods.includes(m)) && c.url.test(url)).map((c) => c.check);
}

function guard(sql: Sql, checks: Check[]): preHandlerHookHandler {
  return async function audienceGuard(req: FastifyRequest) {
    const tenantId = req.user?.tid;
    if (!tenantId) return;
    await withTenant(sql, { tenantId }, async (tx) => {
      for (const check of checks) await check(tx, req, sql);
    });
  };
}

/** Call on the root instance before the routes are registered. */
export function installAudienceGuard(app: FastifyInstance, sql: Sql): void {
  app.addHook("onRoute", (route) => {
    const checks = checksFor(route.url, route.method);
    if (!checks.length) return;
    const own = route.preHandler ? (Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler]) : [];
    route.preHandler = [...own, guard(sql, checks)];
  });
}
