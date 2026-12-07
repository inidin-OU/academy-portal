/** The API's first layer: errors, the route inventory, OpenAPI, idempotency, schemas, the payment accounts and the response headers. */
import type { FastifyInstance } from "fastify";
import { registerErrorHandler } from "../errors.js";
import { privateByDefault } from "../http/cache-control.js";
import { quietNotFound } from "../http/log-redaction.js";
import { recordRoutes } from "../http/route-inventory.js";
import { trackRoutes } from "../http/track-routes.js";
import { installIdempotency } from "../modules/integration-api/idempotency.js";
import { installOpenApi } from "../modules/integration-api/openapi.js";
import { recordAccountRoutes } from "../modules/mcp/route-registry.js";
import type { AppContext } from "./context.js";

export async function registerBasics(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  registerErrorHandler(app);
  quietNotFound(app);
  // First, so that the guard's inventory (ADR 0337) also holds the API's own reference routes.
  recordRoutes(app);
  installOpenApi(app, config.cell.apiUrl);
  installIdempotency(app, { sql: services.sql, redis: services.redis });
  recordAccountRoutes(app);
  await services.directory.ensureSchema();
  await services.identities.ensureSchema();
  await services.domains.ensureSchema();
  await services.portals.ensureSchema();
  // Before migrations ran on a new development database the table may not exist yet: startWorkers reads it again.
  await services.platformStripe
    .refresh()
    .catch((err) => app.log.warn({ err }, "the platform's Stripe account could not be read yet"));
  await services.platformMollie
    .refresh()
    .catch((err) => app.log.warn({ err }, "the platform's Mollie account could not be read yet"));
  await services.platformMangopay
    .refresh()
    .catch((err) => app.log.warn({ err }, "the platform's Mangopay account could not be read yet"));
  await services.platformAdyen
    .refresh()
    .catch((err) => app.log.warn({ err }, "the platform's Adyen account could not be read yet"));
  await services.platformViva
    .refresh()
    .catch((err) => app.log.warn({ err }, "the platform's Viva account could not be read yet"));
  // Baseline response hardening (HLD §18.2). The API serves JSON and media, never pages to frame.
  // Every route handler knows the device and app its token acts through (ADR 0435) and its organisation's region (ADR 0514).
  trackRoutes(app, services.sql, services.redis);
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-academy-cell", config.cell.id);
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header("cross-origin-resource-policy", "cross-origin");
    if (config.env === "production") reply.header("strict-transport-security", "max-age=63072000; includeSubDomains");
    // A signed-in answer holds personal data: no-store unless its route says otherwise (ADR 0292).
    privateByDefault(req, reply);
    return payload;
  });
}
