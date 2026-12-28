/**
 * The Creative Space text editor: a session ticket and updates over HTTP, and the socket that keeps every open
 * editor in step, registered in parts on one app.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type postgres from "postgres";
import { z } from "zod";
import { CreativeTextUpdate } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { loadArtifact, requireArtifactEditor } from "./artifact-access.js";
import { CreativeTextWorkers } from "./text-worker.js";
import { binary, registerTextSocket, textSync, type Connection, type TextSyncDeps } from "./text-sync.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const Params = z.object({ id: z.uuid(), artifactId: z.uuid() });
type Options = { sql: Sql; redis: Redis; apiUrl: string; isLocal: (id?: string) => boolean };
/**
 * The Creative Space text editor's routes: the session, the updates and the socket, with the change feed and the
 * timer that pull for every open editor; the onClose hook ends the connections and the workers.
 */
export async function creativeTextRoutes(app: FastifyInstance, { sql, redis, apiUrl, isLocal }: Options) {
  const workers = new CreativeTextWorkers(),
    connections = new Set<Connection>(),
    sub = redis.duplicate();
  let closing = false;
  const auth = { onRequest: [app.authenticateAccount] };
  const presenceKey = (id: string) => "creative:text:presence:" + id;
  const notify = (id: string) =>
    redis
      .publish("creative:space:" + id, JSON.stringify({ kind: "creative.changed", spaceId: id }))
      .catch(ignorePublishFailure);
  registerTextEditing(app, { sql, redis, apiUrl, workers, auth, notify });
  const deps: TextSyncDeps = {
    app,
    sql,
    redis,
    isLocal,
    workers,
    connections,
    presenceKey,
    isClosing: () => closing,
  };
  const sync = textSync(deps);
  registerTextSocket(app, deps, sync);
  const { schedule } = sync;
  const onChange = (_pattern: string, channel: string) => {
    const sid = channel.slice("creative:space:".length);
    for (const c of connections) if (c.spaceId === sid && c.queued === 0) schedule(c);
  };
  sub.on("pmessage", onChange);
  await sub.psubscribe("creative:space:*");
  const timer = setInterval(() => {
    for (const c of connections) if (c.queued === 0) schedule(c);
  }, 2000);
  timer.unref();
  app.addHook("onClose", async () => {
    closing = true;
    clearInterval(timer);
    sub.off("pmessage", onChange);
    const active = [...connections];
    for (const c of active) c.socket.close(1001, "server closing");
    await Promise.allSettled(active.map((c) => c.chain));
    await workers.close();
    await sub.quit();
  });
}

/** What the HTTP part of the editor uses, built once per registration. */
type EditingContext = {
  sql: Sql;
  redis: Redis;
  apiUrl: string;
  workers: CreativeTextWorkers;
  auth: { onRequest: FastifyInstance["authenticateAccount"][] };
  notify: (id: string) => Promise<unknown>;
};

/** The session ticket for the socket and the updates over HTTP; the editor's state is made on first use. */
function registerTextEditing(app: FastifyInstance, { sql, redis, apiUrl, workers, auth, notify }: EditingContext) {
  async function initialize(tx: Tx, spaceId: string, artifactId: string, writing = false) {
    let artifact = await loadArtifact(tx, spaceId, artifactId, writing);
    if (artifact.kind !== "document" && artifact.kind !== "canvas") throw forbidden();
    if (!artifact.editable) return { artifact, state: null };
    let [saved] = await tx<
      { snapshot: Buffer }[]
    >`select snapshot from creative_text_states where artifact_id=${artifactId}`;
    // Opening an existing editor never waits behind the writer's row lock.
    if (!saved && !writing) {
      artifact = await loadArtifact(tx, spaceId, artifactId, true);
      requireArtifactEditor(artifact);
      [saved] = await tx<
        { snapshot: Buffer }[]
      >`select snapshot from creative_text_states where artifact_id=${artifactId}`;
    }
    if (!saved) {
      const initial = await workers.run(
        artifact.kind === "canvas" ? { mode: "rich" } : { initial: String(artifact.content.text ?? "") },
      );
      await tx`insert into creative_text_states(artifact_id,snapshot) values(${artifactId},${initial.state})`;
      saved = { snapshot: initial.state };
    }
    return { artifact, state: saved.snapshot };
  }
  app.post("/v1/creative/spaces/:id/artifacts/:artifactId/text/session", auth, async (req, reply) => {
    const { id, artifactId } = Params.parse(req.params),
      actor = await creativeActor(sql, req.user);
    // The learning app sends its device token, already checked with its key's proof (ADR 0388); the ticket
    // then carries that token, and the socket checks it again. The web app sends a handle and keeps the
    // token in a cookie (ADR 0371).
    const appToken = req.user.app ? req.headers.authorization?.match(/^DPoP (acad_.+)$/i)?.[1] : undefined;
    const sent = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    const token = appToken ?? (sent ? await app.sessionToken(req, sent) : null);
    if (!token) throw forbidden();
    await withCreative(sql, actor, (tx) => initialize(tx, id, artifactId));
    const ticket = randomUUID(),
      expiresAt = new Date(Date.now() + 30_000).toISOString();
    await redis.set("creative:text:ticket:" + ticket, JSON.stringify({ spaceId: id, artifactId, token }), "EX", 30);
    await notify(id);
    const url = new URL("/v1/creative/text/socket", apiUrl);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return reply.header("Cache-Control", "private, no-store").send({ ticket, socketUrl: url.toString(), expiresAt });
  });
  app.post(
    "/v1/creative/spaces/:id/artifacts/:artifactId/text/updates",
    { ...auth, bodyLimit: 9 * 1024 ** 2 },
    async (req, reply) => {
      const { id, artifactId } = Params.parse(req.params),
        body = parseBody(CreativeTextUpdate, req.body),
        update = binary(body.update, 4 * 1024 ** 2);
      const actor = await creativeActor(sql, req.user);
      const rateKey = "creative:text:rate:" + actor.accountId + ":" + Math.floor(Date.now() / 1000);
      const attempts = await redis.incr(rateKey);
      if (attempts === 1) await redis.expire(rateKey, 5);
      if (attempts > 40) throw new HttpError(429, "creative_busy", "too many text updates");
      const result = await withCreative(sql, actor, async (tx) => {
        const { artifact: a, state } = await initialize(tx, id, artifactId, true);
        requireArtifactEditor(a);
        if (!state) throw notFound("creative text");
        const rich = a.kind === "canvas",
          next = await workers.run({ mode: rich ? "rich" : "text", state, update });
        let revision = a.revision,
          changed = false;
        if (!next.state.equals(state)) {
          await tx`update creative_text_states set snapshot=${next.state} where artifact_id=${artifactId}`;
          const [row] = await tx<
            { revision: number }[]
          >`update creative_artifacts set content=${tx.json(rich ? { doc: next.doc as postgres.JSONValue, text: next.text } : { text: next.text })} where id=${artifactId} returning revision`;
          if (!row) throw forbidden();
          revision = row.revision;
          changed = true;
          const space = await requireCreativeMember(tx, id);
          await creativeEvent(tx, actor, space, "text.updated", artifactId);
        }
        return { requestId: body.requestId, revision, vector: next.vector.toString("base64"), changed };
      });
      if (result.changed) await notify(id);
      const { changed: _changed, ...ack } = result;
      return reply.header("Cache-Control", "private, no-store").send(ack);
    },
  );
}
