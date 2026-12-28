/**
 * The Creative Space text editor's socket: the open connections, what each one is sent and when, and the socket
 * route that admits them with a session ticket.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { WebSocket } from "ws";
import { z } from "zod";
import type { CreativeTextFrame } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Sql } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import { creativeActor, withCreative, type CreativeActor } from "./access.js";
import { loadArtifact } from "./artifact-access.js";
import type { CreativeTextWorkers } from "./text-worker.js";
import { resolveToken } from "../mcp/tokens.js";
import { debugIgnored } from "../../logging/ignored.js";

const Auth = z.object({ op: z.literal("auth"), ticket: z.uuid() });
const Pull = z.object({ op: z.enum(["pull", "seen"]), vector: z.string().max(87_384).optional() });
/** Base64 decoded, at most `max` bytes, or a 400 when the encoding is not canonical. */
export function binary(value: string, max: number) {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new HttpError(400, "creative_invalid_update", "invalid encoding");
  const out = Buffer.from(value, "base64");
  if (out.length > max || out.toString("base64") !== value)
    throw new HttpError(400, "creative_invalid_update", "invalid encoding");
  return out;
}
/** One open editor: its socket, what it was last sent and its queue of pulls. */
export interface Connection {
  id: string;
  spaceId: string;
  artifactId: string;
  token: string;
  socket: WebSocket;
  vector?: Buffer;
  revision: number;
  editable: boolean | null;
  hasState: boolean | null;
  chain: Promise<void>;
  queued: number;
  closed: boolean;
}

/**
 * What the socket's parts share, built once per registration: the services, the open connections, the presence
 * key and whether the server is closing.
 */
export type TextSyncDeps = {
  app: FastifyInstance;
  sql: Sql;
  redis: Redis;
  isLocal: (id?: string) => boolean;
  workers: CreativeTextWorkers;
  connections: Set<Connection>;
  presenceKey: (id: string) => string;
  isClosing: () => boolean;
};

/** A connection's actor, checked again on every pull; a frame to it; and the presence list it is sent. */
function connectionParts({ app, sql, redis, isLocal, presenceKey }: TextSyncDeps) {
  async function current(c: Connection): Promise<CreativeActor> {
    if (c.token.startsWith("acad_")) {
      // The learning app's token: still the app's, still valid, its device still connected (ADR 0388).
      const resolved = await resolveToken(sql, c.token, "");
      if (!resolved?.app || !resolved.acc || (resolved.scp && !resolved.scp.includes("learn:write"))) throw forbidden();
      return creativeActor(sql, resolved);
    }
    const claims = app.jwt.verify<Claims & { iat?: number; exp?: number }>(c.token);
    if (!isLocal(claims.cid) || !claims.acc || !claims.exp) throw forbidden();
    // The same check as every other socket: signed out, ended everywhere, suspended, HR
    // pending, the maintenance lock, a changed address or role all end the session here too.
    if (!(await app.sessionStillValid(claims))) throw forbidden();
    return creativeActor(sql, claims);
  }
  function send(c: Connection, frame: CreativeTextFrame) {
    if (c.closed || c.socket.readyState !== c.socket.OPEN) return;
    if (c.socket.bufferedAmount > 12 * 1024 ** 2) {
      c.socket.close(1013, "slow connection");
      return;
    }
    c.socket.send(JSON.stringify(frame));
  }
  async function presence(c: Connection, member: { id: string; name: string }) {
    const key = presenceKey(c.artifactId),
      now = Date.now();
    await redis.hset(key, c.id, JSON.stringify({ ...member, until: now + 10_000 }));
    await redis.expire(key, 30);
    const rows = await redis.hgetall(key),
      members = new Map<string, { id: string; name: string }>(),
      expired: string[] = [];
    for (const [id, value] of Object.entries(rows)) {
      try {
        const p = JSON.parse(value) as { id: string; name: string; until: number };
        if (p.until > now) members.set(p.id, { id: p.id, name: p.name });
        else expired.push(id);
      } catch {
        expired.push(id);
      }
    }
    if (expired.length) await redis.hdel(key, ...expired);
    send(c, { op: "presence", members: [...members.values()].slice(0, 50) });
  }
  return { current, send, presence };
}
type ConnectionParts = ReturnType<typeof connectionParts>;

/** The pull: the editor's state, sent when it changed, then the presence list. */
function puller({ sql, workers, isClosing }: TextSyncDeps, { current, send, presence }: ConnectionParts) {
  async function pull(c: Connection, force = false) {
    if (c.closed || isClosing()) return;
    const actor = await current(c);
    const data = await withCreative(sql, actor, async (tx) => {
      const [meta] = await tx<
        {
          revision: number;
          title: string;
          editable: boolean;
          memberId: string;
          memberName: string;
          hasState: boolean;
          kind: string;
        }[]
      >`
        select a.revision,a.title,a.kind,creative_artifact_access(a.id,true) as editable,
          exists(select 1 from creative_text_states where artifact_id=a.id) as has_state,
          creative_current_member_id(a.space_id) as member_id,
          creative_member_name(creative_current_member_id(a.space_id)) as member_name
        from creative_artifacts a where a.id=${c.artifactId} and a.space_id=${c.spaceId} and a.kind in ('document','canvas')`;
      if (!meta) throw notFound("creative text");
      const changed =
        force || c.revision !== meta.revision || c.editable !== meta.editable || c.hasState !== meta.hasState;
      if (!changed) return { meta, state: null, fallback: null, changed };
      const [state] = await tx<
        { snapshot: Buffer }[]
      >`select snapshot from creative_text_states where artifact_id=${c.artifactId}`;
      const fallback = state ? null : String((await loadArtifact(tx, c.spaceId, c.artifactId)).content.text ?? "");
      return { meta, state: state?.snapshot ?? null, fallback, changed };
    });
    if (data.changed) {
      const encoded = data.state
        ? await workers.run({
            mode: data.meta.kind === "canvas" ? "rich" : "text",
            state: data.state,
            vector: c.vector,
          })
        : null;
      // Authorization may have changed while encoding a large document.
      await withCreative(sql, await current(c), async (tx) => {
        const [allowed] =
          await tx`select id from creative_artifacts where id=${c.artifactId} and space_id=${c.spaceId}`;
        if (!allowed) throw forbidden();
      });
      send(c, {
        op: "state",
        revision: data.meta.revision,
        title: data.meta.title,
        editable: data.meta.editable,
        update: encoded?.diff.toString("base64") ?? null,
        vector: encoded?.vector.toString("base64") ?? null,
        text: data.fallback,
      });
      c.revision = data.meta.revision;
      c.editable = data.meta.editable;
      c.hasState = data.meta.hasState;
    }
    await presence(c, { id: data.meta.memberId, name: data.meta.memberName });
  }
  return pull;
}

/** The connection's checks and its queue of pulls (at most 16 waiting; an error ends the connection). */
export function textSync(deps: TextSyncDeps) {
  const { app, isClosing } = deps;
  const parts = connectionParts(deps),
    pull = puller(deps, parts),
    { current, send } = parts;
  function schedule(c: Connection, force = false) {
    if (c.closed || isClosing()) return;
    if (c.queued >= 16) {
      c.socket.close(1008, "too many pending frames");
      return;
    }
    c.queued++;
    c.chain = c.chain
      .then(() => pull(c, force))
      .catch((err) => {
        if (c.closed) return;
        const denied =
          (err instanceof HttpError && [401, 403, 404].includes(err.statusCode)) ||
          String((err as { code?: string })?.code).startsWith("FAST_JWT");
        if (!denied)
          app.log.warn(
            {
              code: (err as { code?: string })?.code ?? "unknown",
              message: err instanceof HttpError ? err.message : "text synchronization failed",
            },
            "Creative text synchronization failed",
          );
        send(c, { op: "error", code: denied ? "forbidden" : "creative_busy" });
        c.socket.close(denied ? 4403 : 1013, denied ? "access changed" : "retry later");
      })
      .finally(() => {
        c.queued--;
      });
  }
  return { current, schedule };
}

/** A connection's actor check and its scheduled pull, as textSync builds them. */
export type TextSync = ReturnType<typeof textSync>;

/** The socket: a session ticket first, then pull and seen frames, each answered through the connection's queue. */
export function registerTextSocket(
  app: FastifyInstance,
  { redis, connections, presenceKey }: TextSyncDeps,
  { current, schedule }: TextSync,
) {
  app.get("/v1/creative/text/socket", { websocket: true }, (socket: WebSocket) => {
    let c: Connection | undefined,
      authenticating = false;
    const timer = setTimeout(() => socket.close(4401, "authentication timeout"), 5000);
    timer.unref();
    socket.on("message", (raw: Buffer, isBinary: boolean) => {
      if (isBinary) {
        socket.close(1008, "JSON frame required");
        return;
      }
      let frame: unknown;
      try {
        frame = JSON.parse(raw.toString());
      } catch {
        socket.close(1008, "invalid frame");
        return;
      }
      if (!c) {
        if (authenticating) {
          socket.close(1008, "authentication pending");
          return;
        }
        const auth = Auth.safeParse(frame);
        if (!auth.success) {
          socket.close(4401, "ticket required");
          return;
        }
        authenticating = true;
        void (async () => {
          const value = await redis.getdel("creative:text:ticket:" + auth.data.ticket);
          if (!value) throw forbidden();
          const saved = JSON.parse(value) as { spaceId: string; artifactId: string; token: string };
          c = {
            id: randomUUID(),
            ...saved,
            socket,
            revision: -1,
            editable: null,
            hasState: null,
            chain: Promise.resolve(),
            queued: 0,
            closed: false,
          };
          if (socket.readyState !== socket.OPEN) return;
          if (connections.size >= 200 || [...connections].filter((x) => x.artifactId === c!.artifactId).length >= 50) {
            socket.close(1013, "editor capacity reached");
            return;
          }
          await current(c);
          if (c.closed || socket.readyState !== socket.OPEN) return;
          connections.add(c);
          clearTimeout(timer);
          schedule(c, true);
        })().catch(() => socket.close(4401, "invalid ticket"));
        return;
      }
      const p = Pull.safeParse(frame);
      if (!p.success) {
        socket.close(1008, "invalid frame");
        return;
      }
      try {
        if (p.data.vector) c.vector = binary(p.data.vector, 64 * 1024);
        schedule(c, p.data.op === "pull");
      } catch {
        socket.close(1008, "invalid vector");
      }
    });
    socket.on("close", () => {
      clearTimeout(timer);
      if (c) {
        c.closed = true;
        connections.delete(c);
        void redis
          .hdel(presenceKey(c.artifactId), c.id)
          .catch(debugIgnored("creative.presence", "a presence entry runs out by itself"));
      }
    });
    socket.on("error", () => socket.close());
  });
}
