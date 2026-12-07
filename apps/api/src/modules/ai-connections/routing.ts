/** Which providers serve which task, in order, and the text tasks' own efforts. */
import type { FastifyInstance } from "fastify";
import {
  AI_PURPOSE_ROLE,
  aiPurposeKind,
  SaveAiRoutingRequest,
  type AiEffort,
  type AiPurpose,
} from "@academy/contracts";
import { checkRoutes, connections, inScope, models, saveRoutes, saveTaskEfforts } from "../../ai/connections.js";
import { HttpError, parseBody } from "../../errors.js";
import type { AiSetupContext } from "./context.js";

/** Registers saving the tasks' providers, with the side's write option. */
export function registerRouting(app: FastifyInstance, ctx: AiSetupContext): void {
  const { deps, sql, side, p, view } = ctx;

  /**
   * The providers of every task, in order. Text tasks without providers of their own take the
   * default's, so the default needs one as soon as any text task has some. A provider without an
   * embeddings model can't make embeddings.
   */
  app.put(`${p}/routing`, side.write, async (req) => {
    const body = parseBody(SaveAiRoutingRequest, req.body);
    const scope = side.scope(req);
    const next = Object.fromEntries(Object.entries(body.routes).filter(([, ids]) => ids && ids.length)) as Partial<
      Record<AiPurpose, string[]>
    >;
    const chat = Object.keys(next).some((k) => aiPurposeKind(k as AiPurpose) === "chat");
    if (chat && !next["chat.default"]?.length)
      throw new HttpError(400, "validation_failed", "routes.chat.default: the default needs a provider");
    // Text tasks' own efforts (ADR 0416): all of them when given; a task left out takes its models'.
    const efforts =
      body.efforts &&
      (Object.fromEntries(Object.entries(body.efforts).filter(([, e]) => e)) as Partial<Record<AiPurpose, AiEffort>>);
    const notText = Object.keys(efforts ?? {}).find((k) => aiPurposeKind(k as AiPurpose) !== "chat");
    if (notText) throw new HttpError(400, "validation_failed", `efforts.${notText}: only text tasks take an effort`);
    const by = await side.actor(req);
    await inScope(sql, scope, async (tx) => {
      const problem = checkRoutes(await connections(tx, scope), await models(tx, scope), next);
      if (problem) throw new HttpError(400, "validation_failed", problem);
      await saveRoutes(tx, scope, next, true);
      if (efforts) {
        await tx`delete from ai_task_efforts where tenant_id = ${scope}`;
        await saveTaskEfforts(tx, scope, efforts, by);
      }
    });
    deps.forget(scope);
    await side.record(req, "ai.routing_changed", "ai_routing", {
      tasks: Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v!.length])),
      needs: Object.fromEntries(Object.keys(next).map((k) => [k, AI_PURPOSE_ROLE[k as AiPurpose]])),
      ...(efforts ? { efforts } : {}),
    });
    return view(scope);
  });
}
