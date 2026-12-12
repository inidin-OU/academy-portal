/**
 * What only the portal's own connector host calls, with its secret: its outgoing handshakes' key exchange for the
 * console's post-quantum overview (ADR 0628). The connector host has no database of its own; the API writes for it.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { connectorPaths } from "@academy/contracts";
import { HttpError, parseBody } from "../../../errors.js";
import { sameSecret } from "../../../knowledge/connectors.js";
import { addHandshakes, handshakeRecords } from "../../../ops/tls-handshakes.js";
import type { ConnectorApiContext } from "./context.js";

/** Throws 401 unless the request carries the connector host's secret (and one is set). */
export function requireHostSecret(req: FastifyRequest, secret: string | null | undefined): void {
  const given = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  if (!secret || !sameSecret(given, secret))
    throw new HttpError(401, "unauthorized", "the connector host's secret is required");
}

// The connector host keeps at most 500 (host, group) pairs between its reports (pq-tls).
const HostHandshakes = handshakeRecords(500);

/** Registers the connector host's report of its handshakes (its secret alone). */
export function registerHostHandshakes(app: FastifyInstance, { sql, config }: ConnectorApiContext) {
  app.post(connectorPaths.tlsHandshakes, async (req, reply) => {
    requireHostSecret(req, config.knowledge.hostSecret);
    await addHandshakes(sql, "connector-host", parseBody(HostHandshakes, req.body));
    return reply.code(204).send();
  });
}
