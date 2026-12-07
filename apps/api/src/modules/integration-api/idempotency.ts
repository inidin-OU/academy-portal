import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Claims } from "../../auth/plugin.js";
import { handleSlot } from "../../auth/cookie-session.js";
import type { Redis } from "ioredis";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { secretHash } from "./auth.js";

declare module "fastify" {
  interface FastifyRequest {
    idempotency: { slot: string; fingerprint: string } | null;
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** A finished answer is kept a day; one still being worked on, a few minutes (a crash frees it). */
const KEEP_SECONDS = 24 * 3600;
const PENDING_SECONDS = 300;
const KEY = /^[\x21-\x7e]{1,255}$/;

/**
 * Who the key belongs to, checked as authentication checks it: a machine client by
 * its organisation and id (its tokens change every 15 minutes), an access token by its own secret,
 * a session by its organisation and the session itself. The web app sends a handle (`cs.0`, the same
 * for everyone) in place of the token (ADR 0371): it counts only as the session of its cookie, never
 * as itself. Nothing that can't be checked gets a key, so a key never replays another caller's answer.
 */
async function callerOf(sql: Sql, req: FastifyRequest): Promise<string | null> {
  const sent = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!sent) return null;
  if (sent.startsWith("acm_")) {
    const [t] = await sql<
      { clientId: string; tenantId: string }[]
    >`select client_id, tenant_id from machine_tokens where token_hash = ${secretHash(sent)} and expires_at > now()`;
    return t ? `client:${t.tenantId}:${t.clientId}` : null;
  }
  // An access token (a personal or an app's, ADR 0341) is a secret of its own: it names its owner.
  const handle = handleSlot(sent) !== null;
  if (!handle && sent.split(".").length !== 3) return "token:" + sha(sent);
  const token = handle ? await req.server.sessionToken(req, sent) : sent;
  if (!token) return null;
  try {
    const claims = req.server.jwt.verify<Claims>(token);
    return `session:${claims.tid}:${claims.sid ?? claims.sub}`;
  } catch {
    return null;
  }
}

interface Kept {
  fingerprint: string;
  state: "pending" | "done";
  status?: number;
  contentType?: string;
  body?: string;
}

/**
 * `Idempotency-Key` on every writing call of the integration API. Zapier, n8n and Make retry
 * a call that timed out; with the same key and the same request the first answer comes back
 * (`idempotent-replayed: true`) and nothing happens twice. The same key with another request is
 * refused. Answers that say nothing about the change (401, 403, 429, 5xx) are not kept.
 */
export function installIdempotency(app: FastifyInstance, deps: { sql: Sql; redis: Redis }) {
  app.decorateRequest("idempotency", null);
  app.addHook("preHandler", async (req, reply) => {
    if (req.method === "GET" || req.method === "HEAD" || !req.url.startsWith("/v1/integration-api/")) return;
    const key = req.headers["idempotency-key"];
    if (key === undefined) return;
    if (typeof key !== "string" || !KEY.test(key))
      throw new HttpError(400, "invalid_idempotency_key", "Idempotency-Key: 1 to 255 visible ASCII characters");
    const caller = await callerOf(deps.sql, req);
    if (!caller) return;
    const slot = `integration-idempotency:${sha(caller)}:${sha(key)}`;
    const fingerprint = sha(`${req.method} ${req.url} ${JSON.stringify(req.body ?? null)}`);
    const claimed = await deps.redis.set(
      slot,
      JSON.stringify({ fingerprint, state: "pending" }),
      "EX",
      PENDING_SECONDS,
      "NX",
    );
    if (claimed) {
      req.idempotency = { slot, fingerprint };
      return;
    }
    const kept = JSON.parse((await deps.redis.get(slot)) ?? "null") as Kept | null;
    if (kept && kept.fingerprint !== fingerprint)
      throw new HttpError(422, "idempotency_key_reused", "this Idempotency-Key was used for another request");
    if (!kept || kept.state === "pending")
      throw new HttpError(
        409,
        "idempotency_in_progress",
        "a request with this Idempotency-Key is still being processed",
      );
    return reply
      .code(kept.status!)
      .header("content-type", kept.contentType!)
      .header("idempotent-replayed", "true")
      .send(kept.body);
  });
  app.addHook("onSend", async (req, reply, payload) => {
    const kept = req.idempotency;
    if (!kept) return payload;
    req.idempotency = null;
    const status = reply.statusCode;
    if (status >= 500 || status === 401 || status === 403 || status === 429 || typeof payload !== "string")
      await deps.redis.del(kept.slot);
    else {
      const done: Kept = {
        fingerprint: kept.fingerprint,
        state: "done",
        status,
        contentType: String(reply.getHeader("content-type") ?? "application/json"),
        body: payload,
      };
      await deps.redis.set(kept.slot, JSON.stringify(done), "EX", KEEP_SECONDS);
    }
    return payload;
  });
}
