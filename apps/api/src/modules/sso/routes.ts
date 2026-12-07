/**
 * The company sign-in administration routes, in parts: the shared context in admin-context.ts, the connections,
 * the Google directory and the email domains in admin-*.ts, registered here on one scope.
 */
import type { FastifyInstance } from "fastify";
import { adminContext, type SsoAdminDeps } from "./admin-context.js";
import { registerConnectionRoutes } from "./admin-connections.js";
import { registerDirectoryRoutes } from "./admin-directory.js";
import { registerDomainRoutes } from "./admin-domains.js";

/**
 * Company sign-in, set up by an organisation's administrators: their own app registration
 * (Microsoft Entra, Google Workspace or another OpenID Connect provider) and the email domains it
 * signs in, each proven with a DNS TXT record. A connection is switched on once it was tested
 * and has a proven domain; changing the directory, issuer, client or secret switches it off.
 */
export async function ssoAdminRoutes(app: FastifyInstance, deps: SsoAdminDeps) {
  const ctx = adminContext(app, deps);
  // Added before the routes, in this scope, so every answer is no-store, refusals of the preHandler too.
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("Cache-Control", "no-store");
    return payload;
  });
  // Registered on `app` itself, not in a child scope, so the hook above applies to them; in this order.
  registerConnectionRoutes(app, ctx);
  registerDirectoryRoutes(app, ctx);
  registerDomainRoutes(app, ctx);
}
