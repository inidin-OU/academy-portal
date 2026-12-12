// The media session: a cookie or a signed pass in the address that opens media files for a signed-in viewer (ADR 0337).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import type { Claims } from "./plugin.js";
import type { PurposeKey } from "../crypto/purpose-keys.js";

/**
 * The media cookie (ADR 0337): pictures, films, downloads and learning content need a session, also
 * where the browser loads them itself and can't send the bearer token (a native HLS player, an
 * `<img>`, a download link, the content host's frames). A signed-in call opens a media session tied
 * to the person's session: a random id in an httpOnly, Secure cookie, scoped to the media paths, that
 * lasts at most an hour (never longer than the session) and is renewed while the person is signed in.
 * Every use checks the session behind it again, so signing out everywhere, a suspension or an
 * erasure ends it as well; signing out here closes it at once. A leaked media address alone opens
 * nothing: the signed token in it stays the second factor (asset, organisation, expiry).
 */
export const MEDIA_COOKIE = "academy_media";
export const MEDIA_SESSION_SECONDS = 3600;
/** The API host's paths the cookie goes to: nowhere else. */
export const MEDIA_COOKIE_PATHS = [
  "/v1/media/",
  "/v1/covers/",
  "/v1/avatars/",
  "/v1/material-pictures/",
  "/v1/slide-design-logos/",
  "/v1/presentation-files/",
  "/v1/course-files/",
  "/v1/live-files/",
  "/v1/submission-files/",
  "/v1/marketplace/invoices/",
  // The operator's mascot (ADR 0365).
  "/v1/mascot/files/",
  // An audio version's episodes for the web app's native player (ADR 0438); nothing else lives there.
  "/v1/course-audio/",
  // Signing out (DELETE /v1/media-session) needs the cookie to close its session.
  "/v1/media-session",
] as const;
/**
 * The media routes a session from a foreign LMS (cmi5, LTI) may reach. Those with a
 * signed token open only what belongs to the launched course (media/viewer.ts), and so do lesson pictures
 * (media/lesson-pictures.ts); the other pictures live at addresses nobody can guess, as for everyone signed in.
 * Every other media route (audio versions,
 * live and submission files, invoices, the companion's models, an administrator's preview) answers
 * 403 lms_guest. test/media-sessions.test.ts keeps the list to routes that exist.
 */
export const LMS_GUEST_MEDIA_ROUTES: ReadonlySet<string> = new Set([
  "/v1/media/:token/*",
  "/v1/presentation-files/:token/*",
  "/v1/course-files/:token",
  "/scorm/:token/*",
  "/scorm/standards/:token/*",
  "/scorm/standards-runtime/*",
  "/v1/covers/*",
  "/v1/lesson-pictures/*",
  "/v1/avatars/*",
  "/v1/material-pictures/*",
  "/v1/slide-design-logos/*",
  "/v1/mascot/files/:version/:name",
]);
/** On the content host (SCORM, H5P, cmi5 and xAPI packages): its own cookie, for its package paths only. */
export const CONTENT_COOKIE_PATH = "/scorm/";
/** How long a ticket for the content host lasts: the frame opens it at once. */
export const CONTENT_TICKET_SECONDS = 120;

type SessionClaims = Claims & { iat?: number; exp?: number };

const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
const sessionKey = (id: string) => sessionKeyOfHash(sha(id));
const sessionKeyOfHash = (hash: string) => `media-session:${hash}`;

/**
 * A media pass (organisations' own portal domains): there the API is another site and the browser
 * sends the media cookie (SameSite=Strict) nowhere. A pass is the same media session, in the path:
 * `/v1/pass/<pass>/v1/…`, for one media path or the paths under one prefix (a film's playlists and
 * segments, which a native player loads relative to the playlist). It holds the hash of the media
 * session's id (never the id itself: that would be the cookie), the path and its end, signed. Every
 * use checks the session behind it again, like the cookie; the route's own checks (the token in its
 * path, the organisation, an LMS guest's course) follow as for every other sign-in.
 */
export const MEDIA_PASS_PREFIX = "/v1/pass/";
const PASS_URL = /^\/v1\/pass\/([A-Za-z0-9_-]{1,400}\.[A-Za-z0-9_-]{43})(\/v1\/[^?#]*)(\?.*)?$/;
/** What a pass may name: a media path of the API host, without dot segments or encoded separators. */
export const mediaPassPath = (path: string): boolean =>
  path.length <= 1024 &&
  /^\/v1\/[A-Za-z0-9._~/-]+$/.test(path) &&
  !/(^|\/)\.\.?(\/|$)/.test(path) &&
  MEDIA_COOKIE_PATHS.some((p) => p !== "/v1/media-session" && path.startsWith(p));
type PassClaims = { h: string; p: string; e: number };
const b64 = (v: string) => Buffer.from(v).toString("base64url");
const passSignature = (secret: string, payload: string) =>
  createHmac("sha256", secret).update(`media_pass:${payload}`).digest();

/** A pass for `path` (or, ending in "/", every path under it) of this media session, until `end` (epoch seconds). */
export function signMediaPass(secret: PurposeKey, sessionId: string, path: string, end: number): string {
  const payload = b64(JSON.stringify({ h: sha(sessionId), p: path, e: end } satisfies PassClaims));
  return `${payload}.${passSignature(secret.key, payload).toString("base64url")}`;
}

/** The pass's claims when it is signed, not expired and names `path`; else null. */
export function verifyMediaPass(secret: PurposeKey, pass: string, path: string): PassClaims | null {
  const [payload, sig] = pass.split(".");
  if (!payload || !sig) return null;
  const given = Buffer.from(sig, "base64url");
  // The pass key, and the old one while the switch's overlap lasts (ADR 0619).
  const signed = secret.accepted().some((key) => {
    const expected = passSignature(key, payload);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!signed) return null;
  try {
    const c = JSON.parse(Buffer.from(payload, "base64url").toString()) as PassClaims;
    if (typeof c.h !== "string" || typeof c.p !== "string" || typeof c.e !== "number" || c.e * 1000 <= Date.now())
      return null;
    if (!mediaPassPath(path) || !(path === c.p || (c.p.endsWith("/") && path.startsWith(c.p)))) return null;
    return c;
  } catch {
    return null;
  }
}

/**
 * For Fastify's rewriteUrl: a pass's address goes to the route of the path in it, and the pass waits
 * on the request for `signedInMedia`. The pass never reaches a log line (the address is rewritten first).
 */
export function takeMediaPass(raw: { url?: string; mediaPass?: string }): string {
  const url = raw.url ?? "/";
  const m = url.startsWith(MEDIA_PASS_PREFIX) ? PASS_URL.exec(url) : null;
  if (!m) return url;
  raw.mediaPass = m[1];
  return m[2]! + (m[3] ?? "");
}

/** How long a pass for a download lasts: the browser fetches it at once. */
export const MEDIA_PASS_DOWNLOAD_SECONDS = 300;
/** What plays for a while (an audio version's episode, a film's segments) may use its pass to the media session's end. */
const playsAWhile = (path: string) => path.startsWith("/v1/course-audio/") || path.startsWith("/v1/media/");

/**
 * Passes for these paths, of a new media session for these claims (POST /v1/media-passes). A pass in
 * an address is as good as a bearer value for its path: a download's lasts minutes, only what plays
 * for a while lasts as long as its media session.
 */
export async function openMediaPasses(
  redis: Redis,
  secret: PurposeKey,
  claims: SessionClaims,
  paths: string[],
): Promise<{ prefixes: string[] }> {
  const { id, maxAge } = await openMediaSession(redis, claims);
  const now = Math.floor(Date.now() / 1000);
  const end = (p: string) => now + (playsAWhile(p) ? maxAge : Math.min(maxAge, MEDIA_PASS_DOWNLOAD_SECONDS));
  return { prefixes: paths.map((p) => `${MEDIA_PASS_PREFIX}${signMediaPass(secret, id, p, end(p))}`) };
}
const ticketKey = (ticket: string) => `media-ticket:${sha(ticket)}`;
const ID = /^[A-Za-z0-9_-]{43}$/;

/** The media cookie's value in the request, if any. */
export function mediaCookieOf(req: FastifyRequest): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== MEDIA_COOKIE) continue;
    const value = rest.join("=");
    if (ID.test(value)) return value;
  }
  return null;
}

/** Opens a media session for these claims: at most an hour, and never past the session's own end. */
export async function openMediaSession(redis: Redis, claims: SessionClaims): Promise<{ id: string; maxAge: number }> {
  const left = claims.exp ? claims.exp - Math.floor(Date.now() / 1000) : MEDIA_SESSION_SECONDS;
  const maxAge = Math.max(1, Math.min(MEDIA_SESSION_SECONDS, left));
  const id = randomBytes(32).toString("base64url");
  const { sub, tid, roles, name, email, acc, cid, kind, sso, sid, lms, iat, exp } = claims;
  await redis.set(
    sessionKey(id),
    JSON.stringify({ sub, tid, roles, name, email, acc, cid, kind, sso, sid, lms, iat, exp }),
    "EX",
    maxAge,
  );
  return { id, maxAge };
}

export async function closeMediaSession(redis: Redis, id: string): Promise<void> {
  await redis.del(sessionKey(id));
}

/** A one-time ticket the content host turns into its own media cookie (GET /scorm/media-session). */
export async function contentTicket(redis: Redis, claims: SessionClaims): Promise<string> {
  const ticket = randomBytes(32).toString("base64url");
  const { sub, tid, roles, name, email, acc, cid, kind, sso, sid, lms, iat, exp } = claims;
  await redis.set(
    ticketKey(ticket),
    JSON.stringify({ sub, tid, roles, name, email, acc, cid, kind, sso, sid, lms, iat, exp }),
    "EX",
    CONTENT_TICKET_SECONDS,
  );
  return ticket;
}

export async function redeemContentTicket(redis: Redis, ticket: string): Promise<SessionClaims | null> {
  if (!ID.test(ticket)) return null;
  const raw = await redis.getdel(ticketKey(ticket));
  return raw ? (JSON.parse(raw) as SessionClaims) : null;
}

/**
 * The address a content frame opens first: the content host's session page, which sets that host's
 * cookie and sends on to `target` (a path on the content host, with its query and fragment).
 */
export function contentSessionUrl(contentOrigin: string, ticket: string, target: string): string {
  const u = new URL(target, contentOrigin);
  const hash = u.hash;
  u.hash = "";
  // A redirect keeps the fragment of the address it came from: H5P and cmi5 read their parameters there.
  return `${contentOrigin}/scorm/media-session?${new URLSearchParams({ ticket, next: u.pathname + u.search })}${hash}`;
}

/** Whether `next` is a path on the content host's package paths (nothing else is sent to). */
export const contentTarget = (next: string): boolean =>
  next.startsWith(CONTENT_COOKIE_PATH) &&
  !next.startsWith("//") &&
  !next.includes("\\") &&
  !/[\r\n\0]/.test(next) &&
  next.length <= 4000;

/** Set-Cookie for the API host: one per media path, the same value. SameSite=Strict: only the portal's own pages send it. */
export const apiMediaCookies = (id: string, maxAge: number): string[] =>
  MEDIA_COOKIE_PATHS.map(
    (path) => `${MEDIA_COOKIE}=${id}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`,
  );

/**
 * Set-Cookie for the content host. Its frames run sandboxed with an opaque origin (H5P, cmi5, xAPI
 * packages), where browsers send no SameSite=Strict or Lax cookie at all: SameSite=None, partitioned
 * by the page that frames it, host-only and for the package paths only. Who may frame the content host
 * stays decided by its `frame-ancestors`; the token in each address stays the second factor.
 */
export const contentMediaCookie = (id: string, maxAge: number): string =>
  `${MEDIA_COOKIE}=${id}; Path=${CONTENT_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`;

/** Clears the API host's cookies. */
export const clearedApiMediaCookies = (): string[] =>
  MEDIA_COOKIE_PATHS.map((path) => `${MEDIA_COOKIE}=; Path=${path}; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);

/**
 * Who is looking: the session of the bearer token, or the media session of the cookie, checked
 * again (not expired, of this cell, not revoked). Null without either.
 */
export function mediaViewers(app: FastifyInstance, redis: Redis, secret: PurposeKey) {
  // Checked at every use, like a bearer token: signing out everywhere ends the cookie at once.
  async function fromSession(key: string): Promise<Claims | null> {
    const raw = await redis.get(key);
    if (!raw) return null;
    const claims = JSON.parse(raw) as SessionClaims;
    if (!(await app.sessionStillValid(claims))) {
      await redis.del(key);
      return null;
    }
    return claims;
  }
  const fromCookie = (id: string) => fromSession(sessionKey(id));
  /** The media session behind a pass in the address, for the path asked for (own portal domains). */
  async function fromPass(req: FastifyRequest, pass: string): Promise<Claims | null> {
    const claims = verifyMediaPass(secret, pass, (req.url ?? "").split("?")[0]!);
    return claims && /^[A-Za-z0-9_-]{43}$/.test(claims.h) ? fromSession(sessionKeyOfHash(claims.h)) : null;
  }
  async function viewer(req: FastifyRequest): Promise<Claims | null> {
    if (req.headers.authorization) {
      try {
        // The web app sends a handle and keeps the token in a cookie (ADR 0371).
        const sent = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization)?.[1] ?? "";
        const token = await app.sessionToken(req, sent);
        if (!token) return null;
        const claims = app.jwt.verify<Claims>(token);
        return (await app.sessionStillValid(claims)) ? claims : null;
      } catch {
        return null;
      }
    }
    const id = mediaCookieOf(req);
    return id ? fromCookie(id) : null;
  }
  /** preHandler: 401 for anyone without a session (bearer, the learning app's access token, or media cookie). */
  async function signedInMedia(req: FastifyRequest, reply: FastifyReply) {
    // The learning app (ADR 0344) sends its access token: checked like on every other route, scope included;
    // a paired device's as DPoP with a proof of its key (ADR 0363), which authenticateAccount checks.
    if (/^(Bearer|DPoP)\s+acad_/i.test(req.headers.authorization ?? "")) {
      // Counted apart from its REST calls: an offline copy of a film is hundreds of segments.
      req.mediaRequest = true;
      await app.authenticateAccount(req, reply);
      if (reply.sent) return reply;
      req.mediaViewer = req.user as Claims;
      return;
    }
    const pass = (req.raw as { mediaPass?: string }).mediaPass;
    // An address with a pass is sent on as nobody's referrer.
    if (pass !== undefined) reply.header("referrer-policy", "no-referrer");
    const who = pass !== undefined ? await fromPass(req, pass) : await viewer(req);
    if (!who)
      return reply
        .status(401)
        .header("cache-control", "no-store")
        .send({ error: "unauthenticated", message: "sign in to see this" });
    // A session from a foreign LMS: only the media routes its course needs,
    // and those check the token's asset against the launched course (media/viewer.ts).
    if (who.lms && !LMS_GUEST_MEDIA_ROUTES.has(req.routeOptions.url ?? "")) {
      return reply
        .status(403)
        .header("cache-control", "no-store")
        .send({ error: "lms_guest", message: "a sign-in from a learning platform opens only the course it launched" });
    }
    req.mediaViewer = who;
  }
  return { viewer, signedInMedia };
}

declare module "fastify" {
  interface FastifyInstance {
    /** preHandler for pictures, films, downloads and learning content (ADR 0337): a bearer session or the media cookie. */
    signedInMedia: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    /** Who passed `signedInMedia`. */
    mediaViewer?: Claims;
    /** Set by `signedInMedia` for the learning app's token: a media download, limited apart from REST calls. */
    mediaRequest?: boolean;
  }
}
