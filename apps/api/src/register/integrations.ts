/** Access tokens, MCP, OAuth, pairing, the integration API, the catalog, realtime, media, presentations and integrations. */
import type { FastifyInstance } from "fastify";
import { companionEventRoutes } from "../companion/events.js";
import { catalogRoutes } from "../modules/catalog/routes.js";
import { courseLifecycleRoutes } from "../modules/catalog/lifecycle-routes.js";
import { machineOAuthRoutes } from "../modules/integration-api/auth.js";
import { integrationCourseRunRoutes } from "../modules/integration-api/course-runs.js";
import { integrationCourseRoutes } from "../modules/integration-api/courses.js";
import { integrationOnboardingRoutes } from "../modules/integration-api/onboarding.js";
import { integrationApiRoutes } from "../modules/integration-api/routes.js";
import { integrationWriteRoutes } from "../modules/integration-api/writes.js";
import { likenessConsentRoutes } from "../modules/integrations/likeness-routes.js";
import { liveApprovalRoutes } from "../modules/integrations/live-approval-routes.js";
import { integrationRoutes } from "../modules/integrations/routes.js";
import { oauthRoutes } from "../modules/mcp/oauth.js";
import { pairingRoutes } from "../modules/mcp/pairing.js";
import { mcpRoutes } from "../modules/mcp/routes.js";
import { accessTokenRoutes } from "../modules/mcp/tokens.js";
import { mediaProxyRoutes } from "../modules/media/proxy-routes.js";
import { mediaRoutes } from "../modules/media/routes.js";
import { slideAssistantRoutes } from "../modules/presentations/assistant.js";
import { slideDesignRoutes } from "../modules/presentations/designs.js";
import { courseDesignRoutes } from "../modules/presentations/course-designs.js";
import { courseDeckRoutes } from "../modules/presentations/course-decks.js";
import { presentationRoutes } from "../modules/presentations/routes.js";
import { webhookRoutes } from "../modules/webhooks/routes.js";
import { realtimeRoutes } from "../realtime/gateway.js";
import type { AppContext } from "./context.js";

/** Registers the routes that connect tools and other systems (access tokens, MCP, webhooks, realtime) and those of presentations and their designs. */
export async function registerIntegrations(app: FastifyInstance, c: AppContext) {
  const { config, services, siteName, twoStep, passkeys } = c;
  await app.register(accessTokenRoutes, { sql: services.sql, config, redis: services.redis, twoStep, passkeys });
  await app.register(mcpRoutes, { sql: services.sql, redis: services.redis, config, directory: services.directory });
  await app.register(oauthRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    mailer: services.mailer,
    siteName,
  });
  await app.register(pairingRoutes, { sql: services.sql, redis: services.redis, config });
  await app.register(machineOAuthRoutes, { sql: services.sql, redis: services.redis, config });
  await app.register(integrationApiRoutes, { sql: services.sql, redis: services.redis, config });
  await app.register(integrationWriteRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    directory: services.directory,
    identities: services.identities,
    mailer: services.mailer,
  });
  await app.register(integrationOnboardingRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    mailer: services.mailer,
  });
  await app.register(integrationCourseRunRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    kms: services.kms,
  });
  await app.register(integrationCourseRoutes, { sql: services.sql, redis: services.redis, config });
  await app.register(catalogRoutes, { sql: services.sql, hub: services.hub, store: services.store });
  await app.register(courseLifecycleRoutes, { sql: services.sql, hub: services.hub });
  await app.register(realtimeRoutes, {
    sql: services.sql,
    hub: services.hub,
    redis: services.redis,
    apiUrl: config.cell.apiUrl,
    cellId: config.cell.id,
  });
  await app.register(companionEventRoutes, { sql: services.sql, hub: services.hub, allowSignup: config.allowSignup });
  await app.register(mediaRoutes, { sql: services.sql, store: services.store, config });
  await app.register(mediaProxyRoutes, { proxy: services.mediaProxy });
  await app.register(presentationRoutes, {
    sql: services.sql,
    store: services.store,
    config,
    proxy: services.mediaProxy,
  });
  await app.register(slideAssistantRoutes, {
    sql: services.sql,
    store: services.store,
    keyring: services.keyring,
    config,
    gateway: services.ai,
  });
  await app.register(slideDesignRoutes, { sql: services.sql, store: services.store });
  await app.register(courseDesignRoutes, { sql: services.sql });
  await app.register(courseDeckRoutes, { sql: services.sql });
  await app.register(integrationRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    llm: services.ai.llm,
    store: services.store,
    gateway: services.ai,
  });
  await app.register(likenessConsentRoutes, { sql: services.sql, keyring: services.keyring, redis: services.redis });
  await app.register(liveApprovalRoutes, { sql: services.sql, redis: services.redis });
  await app.register(webhookRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    config,
    dispatcher: services.webhooks,
  });
}
