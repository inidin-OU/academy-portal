import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * The web app's session in an httpOnly cookie (ADR 0371).
 *
 * The session token (a JWT) no longer reaches the web app's script: a sign-in answer to the web
 * app sets it as a cookie on the API host, `__Host-academy_s<slot>`, and hands back a handle,
 * `cs.<slot>`, in its place. The web app sends the handle where it sent the token before
 * (`Authorization: Bearer cs.3`, the first frame of a WebSocket); the API takes the token from the
 * cookie of that slot. A slot per account signed in side by side on one device (ADR 0023).
 *
 * The handle alone opens nothing, and the cookie alone opens nothing either: the API takes the
 * cookie only together with the handle, and only from the web app's own origins (the CORS list and
 * active portal domains). A page elsewhere can't send the header without the API's consent, and
 * `SameSite=Strict` keeps the cookie off other sites' requests anyway. So a script that runs on the
 * app's origin can use the session while the page is open, but never carry the token away.
 */
export const SESSION_SLOTS = 10;
const HANDLE = /^cs\.([0-9])$/;
/** The header a web app request names the slot in that a new session would take. */
export const SLOT_HEADER = "x-academy-slot";

export const cookieName = (slot: number) => `__Host-academy_s${slot}`;
/** The slot a handle names; null for anything else (a JWT, an access token). */
export const handleSlot = (token: string | undefined | null): number | null => {
  const m = HANDLE.exec(token ?? "");
  return m ? Number(m[1]) : null;
};
export const handleOf = (slot: number) => `cs.${slot}`;

/** The slot a request asks a new session to take (the web app sends it with every call); null without one. */
export function requestedSlot(req: FastifyRequest): number | null {
  const raw = req.headers[SLOT_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value !== undefined && /^[0-9]$/.test(value) ? Number(value) : null;
}

/** A cookie's value in the request, if any. */
export function cookieOf(req: { headers: { cookie?: string } }, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim() || null;
  }
  return null;
}

/** Set-Cookie for a session: host-only, every path of the API, gone when the token ends. */
export const sessionCookie = (slot: number, token: string, maxAgeSeconds: number) =>
  `${cookieName(slot)}=${token}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; Secure; SameSite=Strict`;
export const clearedSessionCookie = (slot: number) =>
  `${cookieName(slot)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

/** Adds a Set-Cookie to the reply without dropping one already there (the media cookies). */
export function addCookie(reply: FastifyReply, cookie: string): void {
  const had = reply.getHeader("set-cookie");
  const list = had === undefined ? [] : Array.isArray(had) ? had.map(String) : [String(had)];
  void reply.header("set-cookie", [...list, cookie]);
}

/**
 * The session token behind what a request sends: a handle is turned into the token of its slot's
 * cookie, when the request comes from one of the web app's origins; anything else is given back as
 * it is. Null when a handle can't be honoured (another origin, no cookie).
 */
export async function tokenBehind(
  req: { headers: { cookie?: string; origin?: string } },
  sent: string,
  originAllowed: (origin: string | undefined) => Promise<boolean>,
): Promise<string | null> {
  const slot = handleSlot(sent);
  if (slot === null) return sent;
  // A browser always sends Origin to another origin (the API host is one): without it, no cookie.
  if (!req.headers.origin || !(await originAllowed(req.headers.origin))) return null;
  return cookieOf(req, cookieName(slot));
}
