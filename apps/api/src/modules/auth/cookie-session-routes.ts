import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type { Claims } from "../../auth/plugin.js";
import {
  addCookie,
  clearedSessionCookie,
  handleOf,
  handleSlot,
  requestedSlot,
  sessionCookie,
} from "../../auth/cookie-session.js";
import { HttpError } from "../../errors.js";

/**
 * The web app's sessions in httpOnly cookies (ADR 0371).
 *
 * - Every answer to the web app that carries a new session token (signing in, switching
 *   organisations, a company sign-in, Teams) sets it as the cookie of the slot the request named
 *   and gives a handle back in its place, with the session's account and end, which the web app
 *   used to read from the token.
 * - A token the web app holds anyway (a launch from an LMS hands it over in the address fragment, a
 *   session kept from before) is exchanged once for a cookie: `POST /v1/auth/cookie-session`.
 * - Signing out of one account clears its cookie: `DELETE /v1/auth/cookie-session/:slot`.
 */
// Not encapsulated: the hook covers every route that answers with a session.
export const cookieSessionRoutes = fp(
  async (app: FastifyInstance, opts: { revokeSession?: (claims: Claims & { exp?: number }) => Promise<void> }) => {
    app.addHook("preSerialization", async (req, reply, payload) => {
      const slot = requestedSlot(req);
      if (slot === null || !payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
      const token = (payload as { token?: unknown }).token;
      if (typeof token !== "string" || token.split(".").length !== 3) return payload;
      if (!(await app.webOrigin(req.headers.origin))) return payload;
      let claims: Claims & { exp?: number };
      try {
        claims = app.jwt.verify<Claims & { exp?: number }>(token);
      } catch {
        return payload;
      }
      // Only a person's session: a short token minted for one access-token request stays as it is.
      if (!claims.sub || claims.via || !claims.exp) return payload;
      addCookie(reply, sessionCookie(slot, token, claims.exp - Date.now() / 1000));
      void reply.header("cache-control", "no-store");
      return {
        ...payload,
        token: handleOf(slot),
        sessionAccount: claims.acc ?? null,
        sessionExpiresAt: new Date(claims.exp * 1000).toISOString(),
        sessionLms: claims.lms ?? null,
      };
    });

    /** A token the web app holds is put into a cookie; the answer carries the handle instead. */
    app.post("/v1/auth/cookie-session", { preHandler: [app.authenticateAccount] }, async (req) => {
      const sent = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
      if (req.user.via || handleSlot(sent) !== null || sent.startsWith("acad_"))
        throw new HttpError(400, "not_a_session_token", "send the session token itself");
      if (requestedSlot(req) === null || !(await app.webOrigin(req.headers.origin)))
        throw new HttpError(400, "no_slot", "only the web app keeps its session in a cookie");
      return { token: sent };
    });

    /**
     * Signing out of one account on this device: its cookie goes, and its session ends on the server too:
     * a copy of the token taken before is refused from now on.
     */
    app.delete<{ Params: { slot: string } }>(
      "/v1/auth/cookie-session/:slot",
      { preHandler: [app.authenticateAccount] },
      async (req, reply) => {
        const slot = handleSlot(`cs.${req.params.slot}`);
        if (slot === null) throw new HttpError(400, "no_slot", "no such slot");
        if (!req.user.via) await opts.revokeSession?.(req.user as Claims & { exp?: number });
        addCookie(reply, clearedSessionCookie(slot));
        return { ok: true };
      },
    );
  },
);
