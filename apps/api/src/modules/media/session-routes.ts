// The media session's routes: the cookie, the passes for media addresses, and who is looking (ADR 0337).
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Config } from "../../config.js";
import {
  apiMediaCookies,
  clearedApiMediaCookies,
  closeMediaSession,
  contentMediaCookie,
  contentTarget,
  mediaCookieOf,
  mediaPassPath,
  mediaViewers,
  openMediaPasses,
  openMediaSession,
  redeemContentTicket,
} from "../../auth/media-session.js";
import type { Claims } from "../../auth/plugin.js";

/**
 * The media cookie's routes (ADR 0337). Installed before every other route, so they can use
 * `app.signedInMedia`.
 */
export async function installMediaSessions(app: FastifyInstance, { redis, config }: { redis: Redis; config: Config }) {
  const viewers = mediaViewers(app, redis, config.keys.mediaPass);
  app.decorate("signedInMedia", viewers.signedInMedia);
  const content = config.scorm.contentUrl ? new URL(config.scorm.contentUrl) : null;
  const onContentHost = (host: string | undefined) =>
    !!content && (host ?? "").toLowerCase() === content.host.toLowerCase();

  /**
   * Opens a media session for this sign-in, as the cookie. The web app asks at
   * sign-in and every half hour while signed in. Access tokens get none: the cookie is the browser's.
   */
  app.post("/v1/media-session", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    if (req.user.via)
      return reply
        .status(403)
        .send({ error: "forbidden", message: "the media cookie is for the web app, not for access tokens" });
    // A renewal leaves the cookie it replaces to its own end (an hour at most, checked against the
    // session at every use): pictures still loading with it on this page keep working.
    const { id, maxAge } = await openMediaSession(redis, req.user as Claims & { exp?: number });
    return reply
      .header("set-cookie", apiMediaCookies(id, maxAge))
      .header("cache-control", "no-store")
      .send({ expiresAt: new Date(Date.now() + maxAge * 1000).toISOString() });
  });

  /**
   * Media passes for an organisation's own portal domain, where the browser sends the media cookie
   * nowhere (the API is another site): for each media path (or, ending in "/", the paths under it)
   * an address prefix that opens it for this sign-in until the media session ends, at most an hour.
   * The web app asks for them only there; on the portal's own domain the cookie does it.
   */
  const PassRequest = z.object({ paths: z.array(z.string().max(1024)).min(1).max(50) });
  app.post("/v1/media-passes", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    if (req.user.via)
      return reply
        .status(403)
        .send({ error: "forbidden", message: "media passes are for the web app, not for access tokens" });
    const body = PassRequest.safeParse(req.body);
    if (!body.success || !body.data.paths.every(mediaPassPath))
      return reply.status(400).send({ error: "validation_failed", message: "media paths of this API only" });
    return reply
      .header("cache-control", "no-store")
      .send(
        await openMediaPasses(redis, config.keys.mediaPass, req.user as Claims & { exp?: number }, body.data.paths),
      );
  });

  /** Signing out: closes the media session at once and clears the cookie. Needs the cookie (or a session). */
  app.delete("/v1/media-session", async (req, reply) => {
    const id = mediaCookieOf(req);
    const who = id ? null : await viewers.viewer(req);
    if (!id && !who) return reply.status(401).send({ error: "unauthenticated", message: "no media session" });
    if (id) {
      await closeMediaSession(redis, id);
    }
    return reply.header("set-cookie", clearedApiMediaCookies()).header("cache-control", "no-store").send({ ok: true });
  });

  /**
   * On the content host: turns the one-time ticket from a signed-in launch into this host's media
   * cookie and sends the frame on to the package. A ticket is used once and lasts two minutes.
   */
  app.get("/scorm/media-session", async (req, reply) => {
    if (!onContentHost(req.headers.host)) return reply.code(404).send({ error: "not_found", message: "not found" });
    const q = z.object({ ticket: z.string().max(100), next: z.string().max(4000) }).safeParse(req.query);
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer");
    if (!q.success || !contentTarget(q.data.next))
      return reply.code(400).send({ error: "validation_failed", message: "bad link" });
    const claims = await redeemContentTicket(redis, q.data.ticket);
    if (!claims || !(await app.sessionStillValid(claims)))
      return reply
        .code(401)
        .send({ error: "unauthenticated", message: "this link has expired: start again in the portal" });
    const { id, maxAge } = await openMediaSession(redis, claims);
    return reply.header("set-cookie", contentMediaCookie(id, maxAge)).redirect(q.data.next, 303);
  });
}
