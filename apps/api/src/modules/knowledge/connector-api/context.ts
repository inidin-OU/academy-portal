/**
 * What the connector API's route parts share: the services, the limits and Redis keys of the protocol, and the
 * sign-in of a connector with its rate limit, built once per registration.
 */
import type { FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { PROTOCOL_VERSION } from "@academy/contracts";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { Sql, Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { identifyConnector, type ConnectorIdentity } from "../../../knowledge/connectors.js";
import type { KnowledgeIntake } from "../../../knowledge/intake.js";
import type { ConnectorRelay } from "../../../knowledge/relay.js";

/** Protocol versions this portal speaks. */
export const SUPPORTED_PROTOCOLS = [PROTOCOL_VERSION];
/** The largest Markdown a connector may send for one document. */
export const MAX_MARKDOWN_BYTES = 5_000_000;
/** Originals fetched for an administrator pass through Redis briefly, so they may not be large. */
export const MAX_FETCH_BYTES = 25 * 1024 * 1024;
const REQUESTS_PER_MINUTE = 1200;
/** How long a new channel may stay silent before it says hello. */
export const HELLO_TIMEOUT_MS = 10_000;
/** The keyring field that seals a source's cursor. */
export const F_CURSOR = "knowledge_sources.cursor";
/** The keyring field that seals a source's change-notification secret. */
export const F_NOTIFY = "knowledge_sources.notify_secret";

/** Redis keys of a `fetch` request: who waits, and the original's bytes and type. */
export const fetchKeys = (requestId: string) => ({
  wait: `kc:fetch:wait:${requestId}`,
  data: `kc:fetch:data:${requestId}`,
  type: `kc:fetch:type:${requestId}`,
});
/** Redis key of the sources' status a connector last sent over its channel. */
export const statusKey = (connectorId: string) => `kc:status:${connectorId}`;
/** The answer to `people` (ADR 0063): who waits, and the uploaded list. */
export const peopleKeys = (requestId: string) => ({
  wait: `kc:people:wait:${requestId}`,
  data: `kc:people:data:${requestId}`,
});

/** The services the connector API needs. */
export interface ConnectorApiDeps {
  sql: Sql;
  redis: Redis;
  keyring: Keyring;
  config: Config;
  relay: ConnectorRelay;
  intake: KnowledgeIntake;
}

/** Builds the shared context once per registration: one identity map and one rate limit for all route parts. */
export function connectorApiContext({ sql, redis, keyring, config, relay, intake }: ConnectorApiDeps) {
  const identities = new WeakMap<object, ConnectorIdentity>();
  // Sources post change notifications here (see hooks.ts); they need HTTPS.
  const hooksBase = config.cell.apiUrl.startsWith("https://") ? config.cell.apiUrl.replace(/\/$/, "") : null;
  const identify = async (req: FastifyRequest) => {
    const c = await identifyConnector(sql, req, config.knowledge.hostSecret);
    const key = `kc:rl:${c.id}:${Math.floor(Date.now() / 60_000)}`;
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 120);
    if (n > REQUESTS_PER_MINUTE)
      throw new HttpError(429, "rate_limited", "too many requests from this connector; slow down");
    identities.set(req.raw, c);
  };
  const connectorOf = (req: FastifyRequest) => identities.get(req.raw)!;
  const guarded = { preHandler: identify };

  const sourceOf = async (tx: Tx, c: ConnectorIdentity, sourceId: string) => {
    // Signed in only for the HR connection: no documents while knowledge sources are off.
    if (!c.knowledge)
      throw new HttpError(403, "knowledge_disabled", "knowledge sources are switched off for this organisation");
    if (!/^[0-9a-f-]{36}$/.test(sourceId)) throw new HttpError(404, "source_not_found", "no such source");
    const [s] = await tx<{ id: string; contentPolicy: "markdown_only" | "files_allowed" }[]>`
      select id, content_policy from knowledge_sources where id = ${sourceId} and connector_id = ${c.id}
    `;
    if (!s) throw new HttpError(404, "source_not_found", "no such source for this connector");
    return s;
  };

  return {
    sql,
    redis,
    keyring,
    config,
    relay,
    intake,
    hooksBase,
    identify,
    connectorOf,
    guarded,
    sourceOf,
  };
}

/** The services plus the sign-in helpers every route part uses: `guarded` signs the connector in first. */
export type ConnectorApiContext = ReturnType<typeof connectorApiContext>;
