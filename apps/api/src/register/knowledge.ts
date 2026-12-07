/** Badges, keys, the connector API and the organisation's knowledge. */
import type { FastifyInstance } from "fastify";
import { liveNamesOf } from "../knowledge/live-names.js";
import { badgeRoutes } from "../modules/badges/routes.js";
import { keyRoutes } from "../modules/compliance/keys.js";
import { knowledgeAccessRoutes } from "../modules/knowledge/access.js";
import { knowledgeAdminRoutes } from "../modules/knowledge/admin-routes.js";
import { knowledgeConflictRoutes } from "../modules/knowledge/conflicts.js";
import { connectorApiRoutes } from "../modules/knowledge/connector-api.js";
import { knowledgeCourseRoutes } from "../modules/knowledge/courses.js";
import { courseFreshnessRoutes } from "../modules/knowledge/freshness.js";
import { knowledgeHookRoutes } from "../modules/knowledge/hooks.js";
import { knowledgeLiveRoutes } from "../modules/knowledge/live.js";
import { knowledgeRoutes } from "../modules/knowledge/routes.js";
import { knowledgeSearchRoutes } from "../modules/knowledge/search.js";
import { knowledgeTopicRoutes } from "../modules/knowledge/topics.js";
import { knowledgeUploadRoutes } from "../modules/knowledge/uploads.js";
import type { AppContext } from "./context.js";

export async function registerKnowledge(app: FastifyInstance, c: AppContext) {
  const { config, services, twoStep, passkeys } = c;
  await app.register(badgeRoutes, { sql: services.sql, config });
  await app.register(keyRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    redis: services.redis,
    twoStep,
    passkeys,
  });
  await app.register(connectorApiRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    config,
    relay: services.connectors,
    intake: services.intake,
  });
  await app.register(knowledgeRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    config,
    relay: services.connectors,
  });
  await app.register(knowledgeHookRoutes, { sql: services.sql, keyring: services.keyring, relay: services.connectors });
  await app.register(knowledgeLiveRoutes, { sql: services.sql, relay: services.connectors });
  await app.register(knowledgeAccessRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    identities: services.identities,
    cellId: config.cell.id,
    graph: config.msGraph,
    google: config.googleApis,
    log: app.log,
  });
  await app.register(knowledgeAdminRoutes, { ...services, relay: services.connectors });
  // Files people upload into the organisation's knowledge (ADR 0400).
  await app.register(knowledgeUploadRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    intake: services.intake,
    mailer: services.mailer,
    log: app.log,
  });
  await app.register(knowledgeTopicRoutes, { sql: services.sql });
  await app.register(knowledgeConflictRoutes, { sql: services.sql, keyring: services.keyring });
  await app.register(knowledgeSearchRoutes, { ...services, gateway: services.ai, live: liveNamesOf(services) });
  await app.register(knowledgeCourseRoutes, { sql: services.sql, llm: services.ai.llm });
  await app.register(courseFreshnessRoutes, { sql: services.sql });
}
