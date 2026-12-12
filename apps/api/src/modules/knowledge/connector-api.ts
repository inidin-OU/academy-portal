/**
 * The connector protocol's portal side: registers the data API and the channel from their parts under
 * connector-api/, which share one context, and exports the protocol's Redis keys and fetch limit.
 */
import type { FastifyInstance } from "fastify";
import { registerPeopleResult } from "./connector-api/answers.js";
import { registerChannel } from "./connector-api/channel.js";
import { registerConfig } from "./connector-api/config.js";
import { connectorApiContext, type ConnectorApiDeps as Deps } from "./connector-api/context.js";
import { registerDocumentDeletes, registerDocumentUpserts } from "./connector-api/documents.js";
import { registerFileRoutes } from "./connector-api/files.js";
import { registerHostHandshakes } from "./connector-api/host.js";
import { registerRunReports, registerSourceState } from "./connector-api/sources.js";

export { MAX_FETCH_BYTES, fetchKeys, peopleKeys, statusKey } from "./connector-api/context.js";

/**
 * The connector protocol's portal side (ADR 0016): the data API under /v1/connector and the
 * channel. Connectors sign in with their token, the connector host with its secret.
 */
export async function connectorApiRoutes(app: FastifyInstance, { sql, redis, keyring, config, relay, intake }: Deps) {
  const ctx = connectorApiContext({ sql, redis, keyring, config, relay, intake });

  registerConfig(app, ctx);
  registerHostHandshakes(app, ctx);
  registerSourceState(app, ctx);
  registerDocumentUpserts(app, ctx);
  registerDocumentDeletes(app, ctx);
  registerRunReports(app, ctx);
  // Content and originals in their own scope, with the answer to `fetch`; the answer to `people` after it.
  await registerFileRoutes(app, ctx);
  registerPeopleResult(app, ctx);

  // ── The channel ─────────────────────────────────────────────────────────

  registerChannel(app, ctx);
}
