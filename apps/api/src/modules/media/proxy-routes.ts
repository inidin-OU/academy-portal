import type { FastifyInstance } from "fastify";
import type { MediaProxy } from "../../media/proxy.js";

/**
 * Providers' preview pictures and sounds, from our API instead of the provider's host (ADR 0336,
 * 0334), for signed-in people only. The web app
 * fetches them with the bearer token and shows them from a `blob:` address; picture and audio
 * elements never get this address. A key belongs to the organisation whose answer handed it out (or
 * to the platform): another organisation's key answers 404, like a key never made. A session without
 * an organisation opens only the platform's. Access tokens (MCP, automation) can't: these files are
 * for the web app's pickers. The browser never names a provider address, so this is no open proxy
 * (media/proxy.ts).
 */
export async function mediaProxyRoutes(app: FastifyInstance, { proxy }: { proxy: MediaProxy }) {
  app.get("/v1/media-proxy/:key", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const { key } = req.params as { key: string };
    // Whatever the answer: never stored by a shared cache, never run as a page, no referrer onwards.
    reply
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("referrer-policy", "no-referrer");
    if (req.user.via) {
      return reply
        .status(403)
        .header("cache-control", "no-store")
        .send({ error: "forbidden", message: "provider previews are for the web app, not for access tokens" });
    }
    const got = await proxy.serve(key, { tenantId: req.user.tid || null });
    if (!got.ok) {
      req.log.info({ status: got.status, reason: got.reason }, "media proxy refused");
      return reply
        .status(got.status)
        .header("cache-control", "no-store")
        .send({ error: got.status === 404 ? "not_found" : "media_unavailable", message: got.reason });
    }
    // Beside what is there already (Origin, from CORS).
    const vary = reply.getHeader("vary");
    return (
      reply
        .header("vary", vary ? `${String(vary)}, authorization` : "authorization")
        .header("content-type", got.type)
        .header("content-length", String(got.body.length))
        .header("content-disposition", "inline")
        // The same key is always the same provider address: the person's browser keeps it a day, and
        // only for the same sign-in.
        .header("cache-control", "private, max-age=86400")
        .send(got.body)
    );
  });
}
