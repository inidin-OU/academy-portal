/**
 * The outgoing webhook routes: the plugin's request decoration and no-store hook here, the routes in parts under
 * routes/, registered in this order on one app and sharing one context built per registration.
 */
import type { FastifyInstance } from "fastify";
import type { AuthDeps } from "../integration-api/auth.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { WebhookDispatcher } from "../../webhooks/delivery.js";
import { webhookContext } from "./routes/context.js";
import { registerRestHooks, registerWebhookChanges, registerWebhookList } from "./routes/subscriptions.js";
import { registerWebhookDeliveries, registerWebhookSecretAndTest } from "./routes/deliveries.js";

/**
 * Outgoing webhooks (Admin → Integrations → Webhooks, ADR 0033): administrators subscribe HTTPS
 * addresses to public events, see what was delivered, send a test and send again.
 */
export async function webhookRoutes(
  app: FastifyInstance,
  { sql, redis, keyring, config, dispatcher }: AuthDeps & { keyring: Keyring; dispatcher: WebhookDispatcher },
) {
  app.decorateRequest("integrationActor", null);
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });
  const ctx = webhookContext({ sql, redis, keyring, config, dispatcher });
  registerWebhookList(app, ctx);
  registerWebhookChanges(app, ctx);
  registerRestHooks(app, ctx);
  registerWebhookSecretAndTest(app, ctx);
  registerWebhookDeliveries(app, ctx);
}
