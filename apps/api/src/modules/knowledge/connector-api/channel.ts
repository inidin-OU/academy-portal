/**
 * The connector's channel: the WebSocket a connector opens, where it says hello with its manifest, keeps the
 * connection alive and answers what the portal asks through the relay.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type postgres from "postgres";
import type { WebSocket } from "ws";
import {
  CHANNEL_PING_MS,
  ConnectorMessage,
  PROTOCOL_VERSION,
  closeCodes,
  connectorPaths,
  type PortalMessage,
} from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HELLO_TIMEOUT_MS, SUPPORTED_PROTOCOLS, statusKey, type ConnectorApiContext } from "./context.js";

/** Registers the channel; it signs the connector in before the WebSocket upgrade. */
export function registerChannel(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, redis, relay, identify, connectorOf } = ctx;

  app.get(
    connectorPaths.channel,
    { websocket: true, preValidation: identify },
    (socket: WebSocket, req: FastifyRequest) => {
      const c = connectorOf(req);
      let detach: (() => Promise<void>) | null = null;
      let lastHeard = Date.now();
      let lastSeenWrite = 0;
      let queue: Promise<void> = Promise.resolve();
      const send = (msg: PortalMessage) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
      };
      const helloTimer = setTimeout(() => socket.close(closeCodes.invalid, "hello expected"), HELLO_TIMEOUT_MS);
      const watchdog = setInterval(() => {
        if (Date.now() - lastHeard > CHANNEL_PING_MS * 3) socket.close(4408, "silent for too long");
      }, CHANNEL_PING_MS);

      const seen = async () => {
        if (Date.now() - lastSeenWrite < 60_000) return;
        lastSeenWrite = Date.now();
        await withTenant(
          sql,
          { tenantId: c.tenantId },
          (tx) => tx`update knowledge_connectors set last_seen_at = now() where id = ${c.id}`,
        );
      };

      const handle = async (raw: string) => {
        lastHeard = Date.now();
        let parsed: ConnectorMessage;
        try {
          parsed = ConnectorMessage.parse(JSON.parse(raw));
        } catch {
          socket.close(closeCodes.invalid, "invalid message");
          return;
        }
        const msg = parsed;
        if (msg.op === "hello") {
          if (!SUPPORTED_PROTOCOLS.includes(msg.protocol))
            return socket.close(closeCodes.outdated, `protocol ${msg.protocol} isn't supported; update the connector`);
          if (msg.manifest.id !== c.type)
            return socket.close(closeCodes.mismatch, `this token belongs to a ${c.type} connector`);
          const local = Object.fromEntries(
            msg.manifest.settings.filter((f) => f.scope === "local").map((f) => [f.key, msg.local[f.key] === true]),
          );
          await withTenant(
            sql,
            { tenantId: c.tenantId },
            (tx) => tx`
          update knowledge_connectors set manifest = ${tx.json(msg.manifest as unknown as postgres.JSONValue)}, version = ${msg.manifest.version},
            hostname = ${msg.host}, local_status = ${tx.json(local)}, last_seen_at = now(), updated_at = now()
          where id = ${c.id}
        `,
          );
          lastSeenWrite = Date.now();
          clearTimeout(helloTimer);
          detach = await relay.attach(c.id, { send, close: (code, reason) => socket.close(code, reason) });
          send({ op: "welcome", connectorId: c.id, protocol: PROTOCOL_VERSION });
          return;
        }
        if (!detach) return socket.close(closeCodes.invalid, "hello first");
        if (msg.op === "ping") {
          send({ op: "pong" });
          await relay.touch(c.id);
          await seen();
        } else if (msg.op === "status") {
          await redis.set(statusKey(c.id), JSON.stringify(msg.sources), "EX", (CHANNEL_PING_MS / 1000) * 4);
        } else {
          relay.answer(
            msg.id,
            msg.ok ? { ok: true, result: msg.result } : { ok: false, code: msg.error.code, message: msg.error.message },
          );
        }
      };

      socket.on("message", (raw) => {
        queue = queue
          .then(() => handle(String(raw)))
          .catch((err) => req.log.warn({ err }, "connector channel: message failed"));
      });
      socket.on("close", () => {
        clearTimeout(helloTimer);
        clearInterval(watchdog);
        void detach?.();
      });
    },
  );
}
