import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { LabModelLogView } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { notFound } from "../../errors.js";
import type { ChatChunk } from "../../ai/raw-chat.js";
import {
  LAB_MODEL_TIMEOUT_MS,
  ModelGatewayError,
  complete,
  gatewaySession,
  modelList,
  prepare,
  providerFailure,
  type ModelGatewayDeps,
} from "../../labs/model-gateway.js";
import type { LabModelLog } from "../../labs/model-log.js";
import { nodePaths } from "../../labs/node-protocol.js";
import { nodeFrom } from "./node-auth.js";
import { labActor, loadProject, withActor } from "./projects.js";

const SessionParams = z.object({ sessionId: z.uuid() });
/** The node takes requests up to 1 MB (S2); the API a little more for the JSON around them. */
const BODY_LIMIT = 1_100_000;

/** The two paths of the gateway (S2, the node protocol's ADR 0548), on the node's side of the API: nothing else is passed through. */
export const MODEL_PATHS = { chat: nodePaths.modelChat(":sessionId"), models: nodePaths.modelModels(":sessionId") };

const sendError = (reply: FastifyReply, err: ModelGatewayError) => reply.code(err.status).send(err.body());

/** The session id from the path; a wrong one answers as an unknown session would. */
function sessionIdOf(params: unknown): string {
  const parsed = SessionParams.safeParse(params);
  if (!parsed.success) throw new ModelGatewayError(404, "session_not_found", "no such session on this node");
  return parsed.data.sessionId;
}

/**
 * The lab AI gateway's routes (ADR 0550): called only by lab nodes with their own token, for a session that
 * runs on them with the model bridge. A streamed answer goes out as server-sent events in OpenAI's form; an
 * error before its first part is a plain OpenAI error, one after it the stream's last event.
 */
export async function labModelRoutes(app: FastifyInstance, deps: ModelGatewayDeps) {
  const node = nodeFrom(deps.sql);

  app.get(MODEL_PATHS.models, async (req, reply) => {
    const me = await node(req);
    try {
      await gatewaySession(deps.sql, me.id, sessionIdOf(req.params));
      return modelList();
    } catch (err) {
      if (err instanceof ModelGatewayError) return sendError(reply, err);
      throw err;
    }
  });

  app.post(MODEL_PATHS.chat, { bodyLimit: BODY_LIMIT }, async (req, reply) => {
    const me = await node(req);
    let started = false;
    try {
      const p = await prepare(deps, me.id, sessionIdOf(req.params), req.body);
      const gone = new AbortController();
      reply.raw.on("close", () => {
        if (!reply.raw.writableFinished) gone.abort();
      });
      const signal = AbortSignal.any([gone.signal, AbortSignal.timeout(LAB_MODEL_TIMEOUT_MS)]);
      if (!p.body.stream) return (await complete(deps, p, { signal })).completion;
      const open = () => {
        if (started) return;
        started = true;
        reply.hijack();
        reply.raw.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          "x-accel-buffering": "no",
        });
      };
      const onChunk = (chunk: ChatChunk) => {
        open();
        reply.raw.write(`data: ${JSON.stringify(chunk)}\n\n`);
      };
      await complete(deps, p, { signal, onChunk });
      open();
      reply.raw.end("data: [DONE]\n\n");
      return reply;
    } catch (err) {
      // Anything else before the stream began is the API's own failure (500), not the model's.
      if (!started && !(err instanceof ModelGatewayError)) throw err;
      const failure = providerFailure(err);
      if (!started) return sendError(reply, failure);
      reply.raw.end(`data: ${JSON.stringify(failure.body())}\n\n`);
      return reply;
    }
  });
}

const LogQuery = z.object({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/**
 * The agent log of a lab project (ADR 0550, E5), read-only: for its owner and editors, and for the trainers
 * of the class whose task it is. Viewers of a shared project don't see it; nothing outside the project does.
 */
export async function labModelLogRoutes(app: FastifyInstance, { sql, log }: { sql: Sql; log: LabModelLog }) {
  app.get(
    "/v1/lab-projects/:id/model-calls",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<LabModelLogView> => {
      const { id } = z.object({ id: z.uuid() }).parse(req.params);
      const query = LogQuery.parse(req.query);
      const actor = await labActor(sql, req.user);
      return withActor(sql, actor, async (tx) => {
        const { row, role } = await loadProject(tx, actor, id, false);
        if (role === "viewer") throw notFound("lab project");
        const project = { id: row.id, tenantId: row.tenantId };
        const calls = await log.list(tx, project, { before: query.before, limit: query.limit });
        return {
          calls,
          total: await log.totals(tx, row.id),
          next: calls.length === query.limit ? (calls.at(-1)?.id ?? null) : null,
        };
      });
    },
  );
}
