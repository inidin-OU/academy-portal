/** Sign-in on every request: session JWTs and the app's tokens, revocation, paused duties, permissions. */
import fastifyJwt from "@fastify/jwt";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import {
  can,
  dutyPermissions,
  dutyRoles,
  hasDuty,
  type OAuthScope,
  type Permission,
  type Role,
} from "@academy/contracts";
import { forbidden, HttpError } from "../errors.js";
import { tokenBehind } from "./cookie-session.js";
import { acceptOlderSessionKeys } from "./session-key-overlap.js";
import type { PurposeKey } from "../crypto/purpose-keys.js";
import { announceRevoked, concerns, onRevoked } from "./revocation-bus.js";

/** JWT claims. `tid` (tenant) is what scopes every data access. */
export interface Claims {
  sub: string;
  tid: string;
  /** The person's roles in this organisation (empty in a session without one). */
  roles: Role[];
  name: string;
  email: string;
  /** The person's account (the same in every organisation they belong to); none for LMS-created people. */
  acc?: string;
  /** Cell the tenant lives in (HLD §20); a token is only valid in its own cell. */
  cid?: string;
  /**
   * "account": a session without an organisation (platform administrators): `sub` and `acc` are the
   * account, `tid` is "" and `roles` empty. Only routes behind `authenticateAccount` accept it.
   */
  kind?: "account";
  /** Signed in with the organisation's company sign-in (its tenant id); see modules/sso/signin.ts. */
  sso?: string;
  /** Minted in-process for one access-token request (MCP): the owner was just checked against the database. */
  via?: "access_token";
  /** From a read-only access token (ADR 0175): only reading requests pass. */
  ro?: boolean;
  /** From an agent's OAuth token with fewer scopes than "mcp" (ADR 0341): only routes of those scopes pass. */
  scp?: OAuthScope[];
  /**
   * A session from a foreign LMS (cmi5, LTI): the person may reach the
   * one course they launched (`course`), or, as an LMS instructor, only the course picker (`picker`).
   * Every other route answers 403 lms_guest (auth/lms-guests.ts).
   */
  lms?: { course?: string; picker?: true };
  /** From a token of the learning app's own client (ADR 0344): it also works on the REST API itself. */
  app?: true;
  /** The OAuth client the token was given to (ADR 0348): shown to the person and support as "via …". */
  oc?: string;
  /** A paired device's token (ADR 0363): the thumbprint of the key every request must prove (DPoP). */
  dpop?: string;
  /** A paired device's id (ADR 0363), for what the device does for itself (push registration, ADR 0386). */
  dev?: string;
  /** One sign-in's id: signing out ends exactly this session on the server (see `revokeSession`). */
  sid?: string;
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: Claims;
    user: Claims;
  }
}

declare module "fastify" {
  interface FastifyRequest {
    /**
     * On the companion's routes, for a free learner in an organisation (ADR 0352): the session in
     * that organisation, for the course material of the conversation at hand. `req.user` is then the
     * learner record in the personal academy, which keeps the companion's vault. Null otherwise.
     */
    companionAt: Claims | null;
    /**
     * The session's roles while its administrative duties are paused for want of a second step
     * (auth/two-factor.ts); null otherwise. `req.user.roles` then lacks the duty roles, so every
     * check sees the pause, the ones written inline too.
     */
    pausedRoles: Role[] | null;
  }
  interface FastifyInstance {
    /** A session in an organisation (every organisation route). */
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Any session, in an organisation or not (the person's own account and platform routes). */
    authenticateAccount: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /**
     * The AI learning companion's routes (ADR 0340): a session in an organisation as `authenticate`,
     * or a platform account's own session, which then acts as its learner record in the personal
     * academy (companion/home.ts), so the companion's vault, memory and plan are a membership's as
     * everywhere else. Platform AI, the account's limits and rules then apply as to every free learner.
     * A free learner's session in an organisation acts as that same record too (ADR 0352): one memory,
     * the platform's; `req.companionAt` keeps the organisation's session for its course material.
     */
    authenticateCompanion: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Whether this session's administrator rights are paused for want of a second step (auth/two-factor.ts). */
    adminPaused: (claims: Claims) => Promise<boolean>;
    /**
     * Whether a token verified once still holds: not expired, of this cell, not revoked. The same
     * test as every HTTP request, for WebSockets when they connect and while they stay open.
     */
    sessionStillValid: (claims: Claims) => Promise<boolean>;
    /**
     * The session token behind what the web app sent (ADR 0371): a handle `cs.<slot>` becomes the
     * token in that slot's cookie, from the web app's own origins only; anything else stays as it is.
     * Null when a handle can't be honoured. For WebSockets and the few routes that pass a session on.
     */
    sessionToken: (req: { headers: { cookie?: string; origin?: string } }, sent: string) => Promise<string | null>;
    /** Whether an origin is the web app's (the CORS list, an active portal domain). */
    webOrigin: (origin: string | undefined) => Promise<boolean>;
  }
}

export { can, isStaff, mayChangeRoles } from "@academy/contracts";

/**
 * preHandler factory: rejects callers without one of `permissions` (see packages/contracts/src/permissions.ts).
 * Administrative duties (running the organisation, its finances, HR) also wait for a second step when one is
 * required (always for global administrators) and the grace period ran out;
 * a caller let in by another of the permissions doesn't wait.
 */
export function requirePermission(...permissions: [Permission, ...Permission[]]) {
  return async (req: FastifyRequest) => {
    const roles = req.pausedRoles ?? req.user.roles;
    const held = permissions.filter((p) => can({ roles }, p));
    if (!held.length) throw forbidden();
    const paused = req.pausedRoles
      ? true
      : held.every((p) => dutyPermissions.includes(p)) && (await req.server.adminPaused(req.user));
    if (paused && held.every((p) => dutyPermissions.includes(p))) throw twoFactorRequired();
  };
}

/**
 * Pauses a session's administrative roles for this request while a required second step is
 * missing: a duty role's checks fail everywhere, also where a route asks `can(req.user, …)` itself.
 * The roles a person keeps without the duties stay; someone with nothing else is a learner.
 */
async function pauseDuties(req: FastifyRequest): Promise<void> {
  const claims = await pausedClaims(req.server, req.user);
  if (claims === req.user) return;
  req.pausedRoles = req.user.roles;
  req.user = claims;
}

/**
 * The same pause outside a request: a session's claims without the duty roles while its second
 * step is due, else the claims themselves. Live connections get it (socket-auth.ts).
 */
export async function pausedClaims(app: FastifyInstance, claims: Claims): Promise<Claims> {
  if (!hasDuty(claims) || !(await app.adminPaused(claims))) return claims;
  const kept = claims.roles.filter((r) => !dutyRoles.includes(r));
  return { ...claims, roles: kept.length ? kept : ["student"] };
}

/** What a session may use besides today's roles: its own roles (a token may carry fewer) and whether administration is paused now. */
export interface SessionScope {
  roles?: readonly Role[];
  paused: boolean;
}
/** The session's own roles and whether its administration is paused now. */
export async function sessionScope(req: FastifyRequest): Promise<SessionScope> {
  return { roles: req.user.roles, paused: await req.server.adminPaused(req.user) };
}
/**
 * The roles in force (ADR 0076): today's roles from the database, never more than
 * the session carries, and no administration while it is paused for want of a second step.
 */
export function rolesInForce(current: readonly Role[], session: SessionScope | null | undefined): Role[] {
  const held = session?.roles ? current.filter((r) => session.roles!.includes(r)) : [...current];
  return session?.paused ? held.filter((r) => !dutyRoles.includes(r)) : held;
}

/** Global administrator, accounting and HR are given and taken only by a global administrator (ADR 0135). */
export const rolesNotYours = () =>
  new HttpError(
    403,
    "global_admin_only",
    "only a global administrator gives or takes the roles global administrator, accounting and HR, or changes people who hold them",
  );

/** The answer when an administrator's duties wait for a second step. */
export const twoFactorRequired = () =>
  new HttpError(
    403,
    "two_factor_required",
    "set up two-step sign-in (an authenticator app or a passkey) to use your administrator rights again",
  );

/** The sign-in plugin's options: the session key and lifetime, and the server's answers to its questions. */
interface AuthOptions {
  /** The session key (ADR 0619): signs every token; older keys verify during the switch's overlap. */
  key: PurposeKey;
  ttl: string;
  /** Epoch seconds before which this membership's or account's tokens are invalid, if any. */
  revokedBefore?: (claims: Claims) => Promise<number | null>;
  /** For a token minted by another cell: the 421 body naming that cell. */
  wrongCell?: (cellId: string | undefined) => object | null;
  adminPaused?: (claims: Claims) => Promise<boolean>;
  /** The OAuth scope a route needs (ADR 0341), checked for sessions that carry scopes; none: they are refused. */
  /** `client`: the learning app's own token on the REST API, or a session an agent's MCP call minted. */
  scopeOf?: (method: string, routeUrl: string, client: "app" | "agent") => OAuthScope;
  /**
   * An access token sent to a REST route (ADR 0344): its owner's claims, a reply for a token of
   * another cell, or null when it isn't valid. Only the learning app's own client gets through.
   * `req` tells a media download (`req.mediaRequest`) from a REST call, for their own limits.
   */
  accessToken?: (
    token: string,
    req: FastifyRequest,
    scheme: "dpop" | "bearer",
  ) => Promise<{ claims: Claims } | { status: number; body: object; headers?: Record<string, string> } | null>;
  /**
   * The claims of the companion's record (see `authenticateCompanion`): for a platform account's own
   * session, and for a free learner's session in an organisation (ADR 0352); null for every other.
   */
  companionClaims?: (claims: Claims) => Promise<Claims | null>;
  /** Whether an origin is the web app's own (ADR 0371): only there is a session cookie taken. */
  webOrigin?: (origin: string | undefined) => Promise<boolean>;
  /** Whether a session from a foreign LMS may reach this route (auth/lms-guests.ts); without it, none may. */
  lmsGuestAllows?: (req: FastifyRequest) => Promise<boolean>;
}

/** The checks behind every authenticate decorator, built once per registration of the plugin. */
function sessionChecks(
  app: FastifyInstance,
  opts: AuthOptions,
  webOrigin: (origin: string | undefined) => Promise<boolean>,
) {
  /** Tokens of erased or locked-out people, and those ended by signing out everywhere, stop working before they expire. */
  async function revoked(claims: Claims): Promise<boolean> {
    const before = opts.revokedBefore && claims.via !== "access_token" ? await opts.revokedBefore(claims) : null;
    const iat = (claims as Claims & { iat?: number }).iat ?? 0;
    return before !== null && iat < before;
  }
  /** The learning app's access token on a REST route (ADR 0344); false when a reply was sent. */
  async function appToken(
    req: FastifyRequest,
    reply: FastifyReply,
    token: string,
    scheme: "dpop" | "bearer",
  ): Promise<boolean> {
    const found = opts.accessToken ? await opts.accessToken(token, req, scheme) : null;
    if (!found) {
      void reply.status(401).send({ error: "unauthenticated", message: "missing or invalid token" });
      return false;
    }
    if ("status" in found) {
      if (found.headers) void reply.headers(found.headers);
      void reply.status(found.status).send(found.body);
      return false;
    }
    // Agents and personal tokens reach the API through MCP; only the learning app is a frontend of its own.
    if (!found.claims.app || !found.claims.scp) {
      void reply.status(403).send({
        error: "use_mcp",
        message:
          "access tokens of AI agents work on the MCP endpoint (/v1/mcp); only the learning app calls the API directly",
      });
      return false;
    }
    req.user = { ...found.claims, via: "access_token" };
    return true;
  }

  /** A session JWT (or the web app's handle for one): valid, of this cell, not revoked; false when a reply was sent. */
  async function sessionJwt(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    // The web app sends a handle and has the token in a cookie (ADR 0371); everyone else a token.
    const sent = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const token = sent ? await tokenBehind(req, sent, webOrigin) : null;
    try {
      if (!token) throw new Error("no token");
      req.user = app.jwt.verify<Claims>(token);
    } catch {
      void reply.status(401).send({ error: "unauthenticated", message: "missing or invalid token" });
      return false;
    }
    const misdirected = opts.wrongCell?.(req.user.cid);
    if (misdirected) {
      void reply.status(421).send(misdirected);
      return false;
    }
    if (await revoked(req.user)) {
      void reply.status(401).send({ error: "unauthenticated", message: "this account is no longer active" });
      return false;
    }
    return true;
  }
  /** Checks the token; false when a reply was sent. */
  async function verified(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    // An access token as Bearer, or a paired device's as DPoP (ADR 0363); a session JWT is always Bearer.
    const auth = /^(Bearer|DPoP)\s+(acad_\S+)$/i.exec(req.headers.authorization ?? "");
    if (auth) {
      // Checked against the database on every request, so revoking it holds at once.
      if (!(await appToken(req, reply, auth[2]!, auth[1]!.toLowerCase() === "dpop" ? "dpop" : "bearer"))) return false;
    } else if (!(await sessionJwt(req, reply))) {
      return false;
    }
    return routeAllowed(opts, req, reply);
  }
  return { revoked, verified };
}

/** What the verified caller may do here: read-only tokens, LMS guests, scoped agents; false when a reply was sent. */
async function routeAllowed(opts: AuthOptions, req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  // A read-only token reads and nothing else, whatever the route would allow its owner.
  if (req.user.ro && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    void reply.status(403).send({ error: "read_only", message: "this access token may only read" });
    return false;
  }
  // A person from a foreign LMS reaches the course they launched and nothing else.
  if (req.user.lms && !(opts.lmsGuestAllows && (await opts.lmsGuestAllows(req)))) {
    void reply.status(403).send({
      error: "lms_guest",
      message: "a sign-in from a learning platform opens only the course it launched",
    });
    return false;
  }
  // An agent allowed only some scopes reaches only their routes, whatever the person may do.
  if (req.user.scp) {
    const needed = opts.scopeOf?.(req.method, req.routeOptions.url ?? req.url, req.user.app ? "app" : "agent");
    if (!needed || !(req.user.scp.includes("mcp") || req.user.scp.includes(needed))) {
      void reply.status(403).send({
        error: "insufficient_scope",
        message: `this connection was not allowed ${needed ?? "this"}; connect the agent again and allow it`,
      });
      return false;
    }
  }
  return true;
}

/** Registers JWT sign-in and the authenticate, authenticateAccount and authenticateCompanion decorators. */
export const authPlugin = fp(async (app: FastifyInstance, opts: AuthOptions) => {
  await app.register(fastifyJwt, { secret: opts.key.key, sign: { expiresIn: opts.ttl } });
  acceptOlderSessionKeys(app, opts.key);
  const webOrigin = opts.webOrigin ?? (async () => false);
  app.decorate("webOrigin", webOrigin);
  app.decorate("sessionToken", (req: { headers: { cookie?: string; origin?: string } }, sent: string) =>
    tokenBehind(req, sent, webOrigin),
  );
  const { revoked, verified } = sessionChecks(app, opts, webOrigin);
  app.decorate("sessionStillValid", async (claims: Claims) => {
    const exp = (claims as Claims & { exp?: number }).exp;
    if (exp !== undefined && exp * 1000 <= Date.now()) return false;
    if (opts.wrongCell?.(claims.cid)) return false;
    return !(await revoked(claims));
  });
  app.decorateRequest("pausedRoles", null);
  app.decorate("authenticate", async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await verified(req, reply))) return reply;
    if (req.user.kind === "account" || !req.user.tid) {
      return reply.status(403).send({ error: "no_organisation", message: "switch to an organisation first" });
    }
    await pauseDuties(req);
  });
  app.decorate("authenticateAccount", async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await verified(req, reply))) return reply;
    // The roles stay as the session has them: these routes show and set up the second step itself
    // (/v1/me/two-factor/required). requirePermission pauses the duties here too; a route that
    // asks can(…) for a duty itself asks adminPaused as well (trash/routes.ts, mentor/access.ts).
  });
  app.decorateRequest("companionAt", null);
  app.decorate("authenticateCompanion", async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await verified(req, reply))) return reply;
    if (req.user.kind === "account") {
      const record = opts.companionClaims ? await opts.companionClaims(req.user) : null;
      if (!record)
        return reply.status(403).send({ error: "no_organisation", message: "switch to an organisation first" });
      req.user = record;
      return;
    }
    if (!req.user.tid)
      return reply.status(403).send({ error: "no_organisation", message: "switch to an organisation first" });
    await pauseDuties(req);
    // A free learner in an organisation's course: the companion is the platform's, with one memory (ADR 0352).
    const home = opts.companionClaims ? await opts.companionClaims(req.user) : null;
    if (home) {
      req.companionAt = req.user;
      req.user = home;
    }
  });
  app.decorate("adminPaused", opts.adminPaused ?? (async () => false));
});

/** How often an open WebSocket checks that its session still holds (besides when told, below). */
export const SESSION_RECHECK_MS = 60_000;
/** How often an open socket checks its session again (tests shorten it). */
export const sessionSocketTiming = { recheckMs: SESSION_RECHECK_MS };

/**
 * Re-checks the session behind an open WebSocket and calls `close` once it no longer holds (expired,
 * revoked, the person locked out): a socket must not outlive its session. At
 * once when any node announces a revocation of this person, account or sign-in, else every
 * minute. Returns the function that stops watching.
 *
 * `watchPause`: the session held duties when the socket opened, so it closes once they pause for want
 * of a second step; the client connects again and has them paused.
 * A socket that opened while paused isn't watched for it, or it would close again and again.
 */
export function watchSession(
  app: FastifyInstance,
  claims: Claims,
  close: () => void,
  everyMs = sessionSocketTiming.recheckMs,
  opts: { watchPause?: boolean } = {},
): () => void {
  const still = async () =>
    (await app.sessionStillValid(claims)) && !(opts.watchPause && (await app.adminPaused(claims)));
  const check = () =>
    void still().then(
      (valid) => valid || close(),
      () => {},
    );
  const timer = setInterval(check, everyMs);
  timer.unref?.();
  const stopListening = onRevoked((r) => concerns(claims, r) && check());
  return () => {
    clearInterval(timer);
    stopListening();
  };
}

/**
 * Redis key holding "tokens of this user issued before <epoch seconds> are no
 * longer valid" (kept longer than any token lives).
 */
export const revokedKey = (userId: string) => `revoked:user:${userId}`;
/** The same for every membership of an account (password reset, sign out everywhere). */
export const revokedAccountKey = (accountId: string) => `revoked:account:${accountId}`;
/** How long a revocation mark is kept: longer than any token lives. */
export const REVOCATION_TTL_SECONDS = 7 * 24 * 3600;
/** Never valid again (erased accounts). */
export const REVOKE_FOREVER = Number.MAX_SAFE_INTEGER;

/** What revoking needs of Redis: the key, and (where there) a way to tell the other nodes at once. */
type RevokingRedis = {
  set(k: string, v: string, ex: "EX", ttl: number): Promise<unknown>;
  publish?: (channel: string, message: string) => Promise<unknown>;
};

/** Revokes every token the user holds now; tokens issued afterwards work (unless revoked forever). */
export async function revokeTokens(redis: RevokingRedis, userId: string, until = Math.floor(Date.now() / 1000) + 1) {
  await redis.set(revokedKey(userId), String(until), "EX", REVOCATION_TTL_SECONDS);
  await announceRevoked(redis, { user: userId });
}

/** Redis key marking one sign-in (`sid`) as ended; it lives until the session's token would expire. */
export const revokedSessionKey = (sid: string) => `revoked:session:${sid}`;

/**
 * Signing out of one session: its token stops working on the
 * server, not only in the browser. A token from before sessions carried an id has none to name, so
 * then every token the membership holds now ends (it signs in anew).
 */
export async function revokeSession(redis: RevokingRedis, claims: Claims & { exp?: number }) {
  const left = claims.exp ? Math.ceil(claims.exp - Date.now() / 1000) : REVOCATION_TTL_SECONDS;
  if (left <= 0) return;
  if (!claims.sid) return revokeTokens(redis, claims.sub);
  await redis.set(revokedSessionKey(claims.sid), "1", "EX", Math.min(left, REVOCATION_TTL_SECONDS));
  await announceRevoked(redis, { sid: claims.sid });
}

/** Revokes every token of every membership of an account. */
export async function revokeAccount(
  redis: RevokingRedis,
  accountId: string,
  until = Math.floor(Date.now() / 1000) + 1,
) {
  await redis.set(revokedAccountKey(accountId), String(until), "EX", REVOCATION_TTL_SECONDS);
  await announceRevoked(redis, { account: accountId });
}
