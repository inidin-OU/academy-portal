// An organisation's region for reading numbers (ADR 0507): read once in a while and kept per request or job.
import type { FastifyInstance, RouteHandlerMethod } from "fastify";
import { isSupportedCountry } from "libphonenumber-js/max";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { withRegion } from "./region-scope.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The region an organisation's texts come from (ADR 0514), for reading numbers in them: the one in
 * its profile, else the seat that counts (its own, else its marketplace seller's country); null when
 * none is known, and then no country is assumed (ADR 0507).
 *
 * A request of a person of an organisation, and a job working on one organisation's document, run
 * with it, so `redact` and the documents' removal of people read it without each caller passing it.
 */

/** Whether a two-letter code is a region numbers can be read for. */
export const knownRegion = (code: string): boolean => isSupportedCountry(code);

/** A region as given in the profile: a known one, or null; an unknown code is refused. */
export function checkedRegion(code: string | null): string | null {
  if (code && !knownRegion(code))
    throw new HttpError(400, "region_unknown", "no phone numbers are known for this country code");
  return code;
}

/** A region changed in its profile is read again at most this long after; within the process at once. */
const KEEP_MS = 60_000;
const kept = new Map<string, { region: string | null; until: number }>();

/** Forgets an organisation's region in this process, after its profile changed. */
export const forgetRegion = (tenantId: string) => kept.delete(tenantId);

/** The region that counts for an organisation, read at most once a minute per process. */
export async function regionOf(sql: Sql, tenantId: string): Promise<string | null> {
  const hit = kept.get(tenantId);
  if (hit && hit.until > Date.now()) return hit.region;
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ region: string | null }[]>`
      select coalesce(p.region, p.seat_country, s.country) as region
      from tenants t
        left join organisation_profiles p on p.tenant_id = t.id
        left join marketplace_sellers s on s.tenant_id = t.id
      where t.id = ${tenantId}`,
  );
  const code = row?.region?.toUpperCase() ?? null;
  const region = code && knownRegion(code) ? code : null;
  if (kept.size > 10_000) kept.clear();
  kept.set(tenantId, { region, until: Date.now() + KEEP_MS });
  return region;
}

/**
 * Runs one organisation's work (a job's document) with its region. When it can't be read the work
 * still runs, without one: numbers are then read by their shape (ADR 0507).
 */
export async function inRegionOf<T>(sql: Sql, tenantId: string | null, fn: () => Promise<T>): Promise<T> {
  if (!tenantId) return fn();
  const region = await regionOf(sql, tenantId).catch(
    warnIgnored(
      "ai.region",
      "the organisation's region couldn't be read: numbers are read by their shape (ADR 0507)",
      null,
    ),
  );
  return withRegion(region, fn);
}

/**
 * Every route registered after this: a request of a person of an organisation runs with its region.
 * The region is read in a last preHandler of the route (after the token was checked and `req.user`
 * is set); the handler itself is called as before, inside the region's scope. Account-only tokens
 * (no organisation) and requests without a token run without one.
 */
export function trackRegion(app: FastifyInstance, sql: Sql): void {
  const regions = new WeakMap<object, string | null>();
  app.addHook("onRoute", (route) => {
    const before = route.preHandler ? (Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler]) : [];
    route.preHandler = [
      ...before,
      async (req) => {
        const tenantId = (req as { user?: { tid?: string } }).user?.tid;
        if (!tenantId) return;
        // Without its region the request still runs: numbers are then read by their shape (ADR 0507).
        const region = await regionOf(sql, tenantId).catch((err: unknown) => {
          req.log.warn({ err }, "the organisation's region could not be read");
          return null;
        });
        regions.set(req, region);
      },
    ];
    const handler = route.handler as RouteHandlerMethod;
    route.handler = function (this: FastifyInstance, req, reply) {
      if (!regions.has(req)) return handler.call(this, req, reply);
      return withRegion(regions.get(req) ?? null, () => handler.call(this, req, reply));
    } as RouteHandlerMethod;
  });
}
