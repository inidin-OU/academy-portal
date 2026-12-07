import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { sameSecret } from "../../knowledge/connectors.js";
import type { ConnectorRelay } from "../../knowledge/relay.js";

const F_NOTIFY = "knowledge_sources.notify_secret";
const Params = z.object({ sourceId: z.uuid() });
/** Microsoft Graph's notification body; other sources can use the same shape. */
const Notifications = z.object({
  value: z
    .array(
      z
        .object({
          clientState: z.string().max(500).optional(),
          subscriptionId: z.string().max(500).optional(),
          lifecycleEvent: z.string().max(100).optional(),
        })
        .passthrough(),
    )
    .max(1000),
});

/**
 * Change notifications from knowledge sources (ADR 0019), public: Microsoft Graph posts here for a
 * source's subscription. The handshake echoes `validationToken`; every notification must carry the
 * source's sealed clientState. A burst of changes becomes one sync a minute. A lifecycle notice that
 * the subscription was removed or needs renewing makes the connector register it again.
 */
export async function knowledgeHookRoutes(
  app: FastifyInstance,
  { sql, keyring, relay }: { sql: Sql; keyring: Keyring; relay: ConnectorRelay },
) {
  app.post("/v1/connector-hooks/:sourceId", async (req, reply) => {
    const token = (req.query as { validationToken?: unknown }).validationToken;
    if (typeof token === "string") {
      // Graph checks the address before it sends anything: the token back, as plain text, at once.
      reply.header("content-type", "text/plain; charset=utf-8");
      return token.slice(0, 2048);
    }
    const params = Params.safeParse(req.params);
    if (!params.success) throw new HttpError(404, "not_found", "unknown source");
    const { sourceId } = params.data;
    const body = Notifications.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "validation_failed", "not a change notification");
    // No tenant is known yet: the owner finds the source.
    const [source] = await sql<{ tenantId: string; connectorId: string; notifySecret: string | null }[]>`
      select tenant_id, connector_id, notify_secret from knowledge_sources where id = ${sourceId}
    `;
    if (!source?.notifySecret) throw new HttpError(404, "not_found", "unknown source");
    const { tenantId } = source;
    const act = await withTenant(sql, { tenantId }, async (tx) => {
      const secret = await keyring.decrypt(tx, tenantId, F_NOTIFY, source.notifySecret!);
      const genuine = body.data.value.filter(
        (n) => typeof n.clientState === "string" && sameSecret(n.clientState, secret),
      );
      if (!genuine.length) throw new HttpError(403, "forbidden", "unknown clientState");
      if (
        genuine.some(
          (n) => n.lifecycleEvent === "subscriptionRemoved" || n.lifecycleEvent === "reauthorizationRequired",
        )
      ) {
        await tx`update knowledge_sources set subscription_expires_at = now() where id = ${sourceId}`;
      }
      const due = await tx`
        update knowledge_sources set sync_requested_at = coalesce(sync_requested_at, now()), notified_at = now()
        where id = ${sourceId} and not paused and (notified_at is null or notified_at < now() - interval '1 minute')
        returning id
      `;
      return due.length > 0;
    });
    if (act) await relay.notify(source.connectorId, { op: "notify", event: "syncNow", sourceId });
    reply.status(202);
    return { accepted: true };
  });
}
