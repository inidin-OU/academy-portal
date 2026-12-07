import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { Claims } from "../auth/plugin.js";

/*
 * Maintenance windows (ADR 0284, migrations/0339_maintenance_windows.sql). The admin console plans
 * and ends them in maintenance_windows; the portal follows from here:
 * - announced: everyone sees when (banner, mail);
 * - warning: the last hour before the lock (the web app warns at 60, 30, 15 and 5 minutes);
 * - locked: every request gets 503 maintenance, nobody signs in, every session from before the lock
 *   is over, the background work rests (main.ts), so nothing writes and a restore loses nothing;
 * - testing: still locked, but the window's test accounts may sign in and use the portal.
 * The lock begins by itself at starts_at once announced (or by hand, locked_at) and ends only by hand.
 */

declare module "fastify" {
  interface FastifyInstance {
    /** Maintenance windows (ADR 0284); absent only in apps built without the guard. */
    maintenance?: Maintenance;
  }
}

export type MaintenancePhase = "none" | "announced" | "warning" | "locked" | "testing";

/** What everyone may know about a window: no reason, no names, no test accounts. */
export interface PublicMaintenance {
  phase: MaintenancePhase;
  window: {
    id: string;
    startsAt: string;
    plannedEndAt: string;
    /** When the lock began; null before. */
    lockedSince: string | null;
    /** The lock runs past the planned end. */
    overrun: boolean;
    /** Plain text per language (de, en, …), possibly empty. */
    note: Record<string, string>;
  } | null;
}

export interface MaintenanceState extends PublicMaintenance {
  /** Accounts that may sign in while testing. */
  testAccounts: ReadonlySet<string>;
  /** Epoch seconds when the latest lock (also one that ended) began: sessions from before it are over. */
  lastLockStart: number | null;
}

/** The warning phase: the last hour before the lock. */
export const WARNING_MS = 60 * 60_000;
/** Nothing long starts in the last half hour before the lock. */
export const HOLD_MS = 30 * 60_000;

const NONE: MaintenanceState = { phase: "none", window: null, testAccounts: new Set(), lastLockStart: null };

interface Row {
  id: string;
  startsAt: Date;
  plannedEndAt: Date;
  lockStart: Date | null;
  testingSince: Date | null;
  testAccounts: string[];
  publicNote: Record<string, unknown>;
}

const notes = (raw: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(raw)
      .filter((e): e is [string, string] => /^[a-z]{2}$/.test(e[0]) && typeof e[1] === "string" && e[1].trim() !== "")
      .map(([k, v]) => [k, v.slice(0, 300)]),
  );

/** The state at `now` from the database: the lock under way, else the next announced window. */
export async function readMaintenance(sql: Sql, now = new Date()): Promise<MaintenanceState> {
  // The lock begins at the earlier of locked_at (by hand) and starts_at (only once announced).
  const rows = await sql<Row[]>`
    select id, starts_at, planned_end_at, testing_since, test_accounts, public_note,
      least(locked_at, case when announced_at is not null then starts_at end) as lock_start
    from maintenance_windows
    where ended_at is null and cancelled_at is null and (announced_at is not null or locked_at is not null)
    order by coalesce(least(locked_at, case when announced_at is not null then starts_at end), starts_at)
    limit 10`;
  const [last] = await sql<{ at: string | null }[]>`
    select floor(extract(epoch from max(least(locked_at, case when announced_at is not null then starts_at end))))::bigint as at
    from maintenance_windows
    where cancelled_at is null and least(locked_at, case when announced_at is not null then starts_at end) <= least(coalesce(ended_at, ${now}), ${now})`;
  const lastLockStart = last?.at ? Number(last.at) : null;
  const locked = rows.find((r) => r.lockStart && r.lockStart <= now);
  const next = locked ?? rows.find((r) => r.lockStart && r.lockStart > now);
  if (!next) return { ...NONE, lastLockStart };
  const phase: MaintenancePhase = locked
    ? locked.testingSince && locked.testingSince <= now
      ? "testing"
      : "locked"
    : next.lockStart!.getTime() - now.getTime() <= WARNING_MS
      ? "warning"
      : "announced";
  return {
    phase,
    window: {
      id: next.id,
      startsAt: next.lockStart!.toISOString(),
      plannedEndAt: next.plannedEndAt.toISOString(),
      lockedSince: locked ? locked.lockStart!.toISOString() : null,
      overrun: !!locked && next.plannedEndAt <= now,
      note: notes(next.publicNote ?? {}),
    },
    testAccounts: new Set(locked ? next.testAccounts : []),
    lastLockStart,
  };
}

export const isLocked = (s: { phase: MaintenancePhase }) => s.phase === "locked" || s.phase === "testing";

export const publicView = (s: MaintenanceState): PublicMaintenance => ({ phase: s.phase, window: s.window });

/**
 * The state, read at most every `ttlMs` (every request asks). Off (tests, which share one database)
 * it is always "none". A failing read keeps the last state: a database that hiccups doesn't open a lock.
 */
export class Maintenance {
  private cached: { at: number; state: MaintenanceState } | null = null;
  private reading: Promise<MaintenanceState> | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly opts: { enabled: boolean; ttlMs?: number; now?: () => Date },
  ) {}

  get enabled() {
    return this.opts.enabled;
  }

  async state(): Promise<MaintenanceState> {
    if (!this.opts.enabled) return NONE;
    const ttl = this.opts.ttlMs ?? 5000;
    const at = Date.now();
    if (this.cached && at - this.cached.at < ttl) return this.cached.state;
    this.reading ??= readMaintenance(this.sql, this.opts.now?.() ?? new Date())
      .then((state) => {
        this.cached = { at: Date.now(), state };
        return state;
      })
      .catch((err: unknown) => {
        if (this.cached) return this.cached.state;
        throw err;
      })
      .finally(() => {
        this.reading = null;
      });
    return this.reading;
  }

  /** Reads anew at the next ask (the tests; a change the console just made). */
  forget() {
    this.cached = null;
  }

  /**
   * Shortly before a lock (the last HOLD_MS) and during it, nothing long starts any more: course
   * factory runs wait until after the maintenance, lab sessions and live media aren't started.
   */
  async holdNewWork(): Promise<boolean> {
    const s = await this.state();
    if (isLocked(s)) return true;
    return s.phase === "warning" && !!s.window && Date.parse(s.window.startsAt) - Date.now() <= HOLD_MS;
  }

  /** For the routes that start something long (a lab session, live media): 503 maintenance_soon in the last half hour. */
  async assertNoNewWork() {
    if (!(await this.holdNewWork())) return;
    const s = await this.state();
    throw new HttpError(503, "maintenance_soon", "a maintenance begins shortly; start this after it", {
      maintenance: publicView(s),
    });
  }

  /** Every way in ends in the session issuers (auth/session.ts): while locked only test accounts get a session. */
  async assertSignIn(accountId: string | null | undefined) {
    const s = await this.state();
    if (!isLocked(s)) return;
    if (s.phase === "testing" && accountId && s.testAccounts.has(accountId)) return;
    throw maintenanceError(s);
  }
}

export const maintenanceError = (s: MaintenanceState) =>
  new HttpError(503, "maintenance", "the Academy is being maintained; please try again later", {
    maintenance: publicView(s),
  });

/** Always answered, also while locked: the health checks, the maintenance state itself. */
const ALWAYS = new Set(["/healthz", "/readyz", "/v1/public/maintenance"]);
/**
 * While testing, the sign-in itself: the session issuers let only test accounts through. (dev-login
 * answers only in development and tests.)
 */
const SIGN_IN = new Set([
  "/v1/auth/dev-login",
  "/v1/auth/methods",
  "/v1/auth/login",
  "/v1/auth/mfa/verify",
  "/v1/auth/passkey/options",
  "/v1/auth/passkey/verify",
  "/v1/auth/switch",
]);

const pathOf = (url: string) => {
  const q = url.indexOf("?");
  return (q < 0 ? url : url.slice(0, q)).replace(/\/+$/, "") || "/";
};

/** Seconds until the planned end (at least a minute): when to ask again. */
const retryAfter = (s: MaintenanceState) =>
  Math.max(60, Math.ceil(((s.window ? Date.parse(s.window.plannedEndAt) : Date.now()) - Date.now()) / 1000));

/** A test account's own session from after the lock began. */
async function testSession(app: FastifyInstance, req: FastifyRequest, s: MaintenanceState): Promise<boolean> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return false;
  try {
    // The web app sends a handle and keeps the token in a cookie (ADR 0371).
    const token = await app.sessionToken(req, header.slice(7));
    if (!token) return false;
    const claims = app.jwt.verify<Claims & { iat?: number }>(token);
    return !!claims.acc && s.testAccounts.has(claims.acc) && (claims.iat ?? 0) >= (s.lastLockStart ?? 0);
  } catch {
    return false;
  }
}

/**
 * The lock for every route (also webhooks: a payment taken during the lock would be lost by a
 * restore; the providers send it again later). Registered before every route.
 */
export function installMaintenanceGuard(app: FastifyInstance, maintenance: Maintenance) {
  app.get("/v1/public/maintenance", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    return publicView(await maintenance.state());
  });
  if (!maintenance.enabled) return;
  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    const path = pathOf(req.url);
    if (ALWAYS.has(path) || req.method === "OPTIONS") return;
    // Public reads write nothing, and the web app's frame needs them to show the maintenance page
    // (the portal's context and the operator's name and logo).
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (path.startsWith("/v1/public/") || path === "/v1/portal/context")
    )
      return;
    const s = await maintenance.state();
    if (!isLocked(s)) return;
    if (s.phase === "testing" && (SIGN_IN.has(path) || (await testSession(app, req, s)))) return;
    reply.header("retry-after", String(retryAfter(s)));
    reply.header("cache-control", "no-store");
    return reply.status(503).send({
      error: "maintenance",
      message: "the Academy is being maintained; please try again later",
      maintenance: publicView(s),
    });
  });
}
