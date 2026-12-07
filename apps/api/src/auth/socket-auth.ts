/** Who a WebSocket's first frame signs in: a web session or the learning app's device token. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { hasDuty, type OAuthScope } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { verifyProof } from "./dpop.js";
import { pausedClaims, watchSession, type Claims } from "./plugin.js";
import { resolveToken } from "../modules/mcp/tokens.js";
import { concerns, onRevoked } from "./revocation-bus.js";

/** How often an open socket of the learning app checks its token again (tests shorten it). */
export const appSocketTiming = { recheckMs: 30_000 };

/** What checking a device token needs: the database, Redis for its proof, the API's address and cell. */
export interface SocketAuthDeps {
  sql: Sql;
  redis?: Redis;
  /** The API's public address: the DPoP proof names `GET <apiUrl><path>`. */
  apiUrl?: string;
  cellId?: string;
}

/** The socket a frame opens: its path (which the DPoP proof names) and the scope an app token must carry. */
export interface SocketTarget {
  path: string;
  scope: OAuthScope;
}

/** The answer to a socket's first frame: the claims in force and how to watch them, or why not. */
export type SocketAuth =
  | { ok: true; claims: Claims; app: boolean; watch: (close: () => void) => () => void }
  | { ok: false; reason: "invalid token" | "session ended" };

/**
 * The first frame of a socket (ADR 0383, extended by ADR 0388): the web app's session handle (its cookie
 * came with the handshake), or the learning app's device token with `dpop`, a proof of the device's key
 * for `GET <api><path>`. The app's token must be the platform's own app's, carry [scope], and is checked
 * again while the socket stays open; it ends with the device, its pairing or the account.
 */
export async function socketClaims(
  app: FastifyInstance,
  req: FastifyRequest,
  frame: { token: string; dpop?: string | undefined },
  deps: SocketAuthDeps,
  target: SocketTarget,
): Promise<SocketAuth> {
  const { path, scope } = target;
  if (frame.token.startsWith("acad_")) {
    const { sql, redis, apiUrl, cellId } = deps;
    if (!redis || !apiUrl) return { ok: false, reason: "invalid token" };
    const resolved = await resolveToken(sql, frame.token, cellId ?? "");
    if (!resolved?.app || (resolved.scp && !resolved.scp.includes(scope)))
      return { ok: false, reason: "invalid token" };
    try {
      // Every token of the app is bound to a device key (ADR 0387); without one it is not the app's.
      if (!resolved.dpop) throw new Error("not bound");
      await verifyProof(redis, {
        proof: frame.dpop,
        method: "GET",
        url: `${apiUrl.replace(/\/+$/, "")}${path}`,
        accessToken: frame.token,
        jkt: resolved.dpop,
      });
    } catch {
      return { ok: false, reason: "invalid token" };
    }
    const token = frame.token;
    const asked: Claims = { ...resolved, via: "access_token" };
    // A due second step pauses an administrator's duties here as over HTTP (auth/plugin.ts).
    const inForce = await pausedClaims(app, asked);
    // Opened with duties: it closes once they pause, as watchSession does for the web app's sessions.
    const watchPause = inForce === asked && hasDuty(asked);
    return {
      ok: true,
      app: true,
      claims: inForce,
      watch: (close) => {
        const holds = async () =>
          !!(await resolveToken(sql, token, cellId ?? "")) && !(watchPause && (await app.adminPaused(asked)));
        const check = () =>
          void holds().then(
            (still) => still || close(),
            () => {},
          );
        const timer = setInterval(check, appSocketTiming.recheckMs);
        timer.unref?.();
        // At once when the person's sessions end on any node, else on the timer.
        const stopListening = onRevoked((r) => concerns(resolved, r) && check());
        return () => {
          clearInterval(timer);
          stopListening();
        };
      },
    };
  }
  let claims: Claims;
  try {
    // The web app sends a handle; the handshake brought its cookie (ADR 0371).
    const token = await app.sessionToken(req, frame.token);
    if (!token) throw new Error("no session");
    claims = app.jwt.verify<Claims>(token);
  } catch {
    return { ok: false, reason: "invalid token" };
  }
  // The same test as HTTP (revoked, locked out, another cell), and again while the socket stays open.
  if (!(await app.sessionStillValid(claims))) return { ok: false, reason: "session ended" };
  // A session from a foreign LMS opens no live connection: its course is lessons only.
  if (claims.lms) return { ok: false, reason: "invalid token" };
  // The duties wait for a due second step here as over HTTP. The watch follows the session itself and,
  // when it opened with duties, closes the socket once they pause.
  const inForce = await pausedClaims(app, claims);
  const watchPause = inForce === claims && hasDuty(claims);
  return {
    ok: true,
    app: false,
    claims: inForce,
    watch: (close) => watchSession(app, claims, close, undefined, { watchPause }),
  };
}
