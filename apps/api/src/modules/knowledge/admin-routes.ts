import type { FastifyInstance } from "fastify";
import type { Keyring } from "../../crypto/keyring.js";
import type { Sql } from "../../db/client.js";
import type { ProbeIo } from "../../knowledge/review-connection.js";
import type { ConnectorRelay } from "../../knowledge/relay.js";
import { knowledgeDocumentRoutes } from "./documents.js";
import { knowledgeHandlingRoutes } from "./handling-routes.js";
import { knowledgePassageRoutes } from "./passages.js";
import { knowledgePrivacyRoutes } from "./privacy-routes.js";
import { knowledgeValidityRoutes } from "./validity-routes.js";

/** The administrators' routes of knowledge sources: the documents and review list, and their data protection (ADR 0482). */
export async function knowledgeAdminRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; keyring: Keyring; probe?: ProbeIo; relay?: ConnectorRelay },
) {
  await app.register(knowledgeDocumentRoutes, { sql: deps.sql, keyring: deps.keyring });
  await app.register(knowledgePassageRoutes, { sql: deps.sql, keyring: deps.keyring });
  await app.register(knowledgeHandlingRoutes, { sql: deps.sql, relay: deps.relay });
  await app.register(knowledgePrivacyRoutes, deps);
  await app.register(knowledgeValidityRoutes, { sql: deps.sql });
}
