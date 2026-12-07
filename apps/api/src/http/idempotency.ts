import type { FastifyReply, FastifyRequest, onSendHookHandler, preHandlerHookHandler } from "fastify";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";

declare module "fastify" {
  interface FastifyRequest {
    idempotencyKey?: string;
  }
}

const KEY_RE = /^[A-Za-z0-9_\-:.]{8,128}$/;

/** A key's first request is still running: no answer stored yet (ADR 0348). */
const PENDING = 0;
/** How long a retry waits for the first request's answer before it is told to try again. */
const WAIT_MS = 5_000;
/** A reservation older than this belongs to a request that never finished (a crashed node): taken over. */
const STALE = "2 minutes";

/**
 * `Idempotency-Key` support for writes that offline clients replay (HLD §11).
 * The first response for a key is stored and returned for every retry, so a
 * request that reached the server before the connection dropped is not
 * applied twice. Keys are scoped to the user. Must run after authentication.
 *
 * The key is reserved before the handler runs (a pending row, `status_code` 0),
 * so of two requests with the same key at the same time only one runs: the other
 * waits for its answer and replays it, or gets 409 while it is still running.
 */
export function idempotency(sql: Sql): { preHandler: preHandlerHookHandler; onSend: onSendHookHandler } {
  const route = (req: FastifyRequest) => `${req.method} ${req.url.split("?")[0]}`;
  const read = (req: FastifyRequest, key: string) =>
    withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ route: string; statusCode: number; response: unknown }[]>`
      select route, status_code, response from idempotency_keys where user_id = ${req.user.sub} and key = ${key}
    `,
    ).then((rows) => rows[0]);
  const forget = (req: FastifyRequest, key: string) =>
    withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx`
      delete from idempotency_keys where user_id = ${req.user.sub} and key = ${key} and status_code = ${PENDING}
    `,
    );
  return {
    async preHandler(req: FastifyRequest, reply: FastifyReply) {
      const key = req.headers["idempotency-key"];
      if (key === undefined) return;
      if (typeof key !== "string" || !KEY_RE.test(key))
        throw new HttpError(400, "bad_idempotency_key", "Idempotency-Key must be 8–128 URL-safe characters");
      const until = Date.now() + WAIT_MS;
      for (;;) {
        // Reserved first: whoever inserts the row runs the request; a reservation left by a request that never finished is taken over.
        const [mine] = await withTenant(
          sql,
          { tenantId: req.user.tid },
          (tx) => tx`
          insert into idempotency_keys (tenant_id, user_id, key, route, status_code, response)
          values (${req.user.tid}, ${req.user.sub}, ${key}, ${route(req)}, ${PENDING}, 'null'::jsonb)
          on conflict (user_id, key) do update set route = excluded.route, created_at = now()
            where idempotency_keys.status_code = ${PENDING} and idempotency_keys.created_at < now() - ${STALE}::interval
          returning 1
        `,
        );
        if (mine) {
          req.idempotencyKey = key;
          return;
        }
        const seen = await read(req, key);
        // Gone: the first request failed for real (a server error) and let go of the key; this one tries to reserve it again.
        if (!seen) continue;
        if (seen.route !== route(req))
          throw new HttpError(422, "idempotency_key_reused", "this Idempotency-Key was used for a different request");
        if (seen.statusCode !== PENDING) {
          reply.header("idempotent-replay", "true");
          return reply.status(seen.statusCode).send(seen.response ?? undefined);
        }
        if (Date.now() >= until)
          throw new HttpError(
            409,
            "idempotency_pending",
            "a request with this Idempotency-Key is still running; try again shortly",
          );
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    async onSend(req, reply, payload) {
      const key = req.idempotencyKey;
      if (!key) return payload;
      // Server errors are not final: let the client retry them for real.
      if (reply.statusCode >= 500) {
        await forget(req, key);
        return payload;
      }
      let body: unknown = null;
      if (typeof payload === "string" && payload.length) {
        try {
          body = JSON.parse(payload);
        } catch {
          await forget(req, key);
          return payload;
        }
      }
      await withTenant(
        sql,
        { tenantId: req.user.tid },
        (tx) => tx`
        update idempotency_keys set status_code = ${reply.statusCode}, response = ${tx.json(body as never)}
        where user_id = ${req.user.sub} and key = ${key} and status_code = ${PENDING}
      `,
      );
      return payload;
    },
  };
}
