// Course factory starts by an agent (MCP or OAuth): the estimate shown, confirmed and then started.
import type { FastifyInstance, FastifyReply, FastifyRequest, onSendHookHandler, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { KitBlockEstimate } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { inScope } from "../../kits/scope.js";
import { topicView } from "../../kits/store.js";
import { orgHasDeepL, translationsView } from "../../kits/translate.js";
import { warnIgnored } from "../../logging/ignored.js";

/**
 * Runs an agent starts in the organisation's course factory (ADR 0530 part 2): only with the estimate
 * the person was shown and the cost cap they confirmed in the conversation. The server holds it, not
 * only the tool: a request made for an agent (an MCP tool, the learning app's token) carries
 * `confirmed`, and a start whose estimate changed, can't be counted, or whose cap differs is refused.
 * A person signed in starts runs in the course studio as before. Going on at a cap stays theirs alone.
 */

/** What the person was shown and confirmed: the estimate in euros, the cap per run, and how many blocks. */
export const ConfirmedStart = z.object({
  estimateEur: z
    .number()
    .min(0)
    .describe("The estimate in euros you showed the person, as topic_kit_estimate or topic_kit_translations gave it"),
  costCap: z.number().positive().describe("The cost cap per run in euros the person confirmed; the same as costCap"),
  blocks: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Writing every block that is due: how many blocks you told the person it starts"),
});
export type ConfirmedStart = z.infer<typeof ConfirmedStart>;

/** A request made for an agent: an access token's (MCP) or a narrowed OAuth token's. */
export const forAgent = (req: FastifyRequest) => req.user?.via === "access_token" || Boolean(req.user?.scp);

/** Euros as shown: to the cent. */
const cents = (eur: number) => Math.round(eur * 100);

type Check = (req: FastifyRequest, confirmed: ConfirmedStart) => Promise<void>;
interface Deps {
  sql: Sql;
  prefix: string;
  owner: (req: FastifyRequest) => string;
  estimate?: (owner: string) => Promise<KitBlockEstimate>;
}
const params = (req: FastifyRequest) => req.params as { id: string; key?: string };
const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;

/** Each start route's check of what the person was shown. */
function checksOf(deps: Deps): Map<string, Check> {
  const { sql, prefix } = deps;

  /** The block estimate as it is now; refused when it can't be counted (ADR 0505 part 4: issues). */
  async function blockEstimate(req: FastifyRequest) {
    const estimate = deps.estimate
      ? await deps
          .estimate(deps.owner(req))
          .catch(
            warnIgnored(
              "kits.block-estimate",
              "the block estimate can't be counted now: the start is refused as without one",
              null,
            ),
          )
      : null;
    if (!estimate || !estimate.complete || estimate.issues?.length || estimate.eur <= 0)
      throw new HttpError(
        409,
        "estimate_incomplete",
        "the cost of writing a block can't be counted now (a task without a model or a price, or too few providers for the third review): the person starts it in the course studio",
        estimate ? { estimate: { eur: estimate.eur, complete: estimate.complete, issues: estimate.issues ?? [] } } : {},
      );
    return estimate;
  }

  const changed = (shownEur: number, nowEur: number, more: Record<string, unknown> = {}) => {
    if (cents(shownEur) !== cents(nowEur))
      throw new HttpError(
        409,
        "estimate_changed",
        `the estimate is ${nowEur.toFixed(2)} € now, not the ${shownEur.toFixed(2)} € shown: show the person the new one and ask again`,
        { estimateEur: nowEur, ...more },
      );
  };

  /** Writing one block. Checking a draft has no estimate of its own: it starts in the course studio. */
  const oneBlock: Check = async (req, confirmed) => {
    if ((body(req).kind ?? "write") !== "write")
      throw new HttpError(
        409,
        "agent_start_no_estimate",
        "checking a draft has no estimate before it starts: the person starts it in the course studio",
      );
    changed(confirmed.estimateEur, (await blockEstimate(req)).eur);
  };

  /** Writing every block without a version: the number of blocks and the total as shown. */
  const manyBlocks: Check = async (req, confirmed) => {
    if (body(req).kind !== "write")
      throw new HttpError(
        409,
        "agent_start_no_estimate",
        "checking drafts has no estimate before it starts: the person starts it in the course studio",
      );
    const { id } = params(req);
    await inScope(sql, "topic", id, deps.owner(req));
    const due = (await topicView(sql, id)).blockList.filter((b) => b.versions.length === 0).length;
    if (confirmed.blocks !== due)
      throw new HttpError(
        409,
        "estimate_changed",
        `${due} blocks are due now, not the ${confirmed.blocks ?? "unnamed"} shown: show the person the new estimate and ask again`,
        { blocks: due },
      );
    const per = (await blockEstimate(req)).eur;
    changed(confirmed.estimateEur, per * due, { blocks: due, perBlockEur: per });
  };

  /** Translating into one language: its estimate from the topic's languages. */
  const translation: Check = async (req, confirmed) => {
    const { id } = params(req);
    await inScope(sql, "topic", id, deps.owner(req));
    const view = await translationsView(sql, id, await orgHasDeepL(sql, deps.owner(req)));
    const language = view.languages.find((l) => l.language === body(req).language);
    // An unknown or the topic's own language: the route says why.
    if (language) changed(confirmed.estimateEur, language.estimate.eur);
  };

  return new Map<string, Check>([
    [`${prefix}/:id/blocks/:key/jobs`, oneBlock],
    [`${prefix}/:id/jobs`, manyBlocks],
    [`${prefix}/:id/translations`, translation],
  ]);
}

const guard =
  (check: Check): preHandlerHookHandler =>
  async (req) => {
    if (!forAgent(req)) return;
    const confirmed = ConfirmedStart.safeParse(body(req).confirmed);
    if (!confirmed.success)
      throw new HttpError(
        400,
        "agent_start_unconfirmed",
        "a run an agent starts needs the estimate shown to the person and the cost cap they confirmed (confirmed)",
      );
    if (typeof body(req).costCap !== "number" || cents(body(req).costCap as number) !== cents(confirmed.data.costCap))
      throw new HttpError(409, "agent_start_cap", "costCap must be the cap the person confirmed (confirmed.costCap)");
    await check(req, confirmed.data);
  };

/** The run's log says it was an agent's start on the person's word, with what they confirmed. */
const logged =
  (sql: Sql): onSendHookHandler =>
  async (req: FastifyRequest, reply: FastifyReply, payload) => {
    if (!forAgent(req) || reply.statusCode !== 201 || typeof payload !== "string") return payload;
    const confirmed = ConfirmedStart.parse(body(req).confirmed);
    const answer = JSON.parse(payload) as { job?: { id: string }; started?: string[] };
    const ids = answer.job
      ? [answer.job.id]
      : (
          await sql<{ id: string }[]>`
          select j.id from kit_jobs j join kit_blocks b on b.id = j.block_id
          where j.topic_id = ${params(req).id} and b.key = any(${answer.started ?? []}::text[]) and j.status in ('queued', 'running', 'waiting')`
        ).map((r) => r.id);
    const note = `started by an AI agent on the person's word: estimate ${confirmed.estimateEur.toFixed(2)} €${confirmed.blocks ? ` for ${confirmed.blocks} blocks` : ""}, cap ${confirmed.costCap.toFixed(2)} € per run`;
    const entry = sql.json([{ at: new Date().toISOString(), stage: "", note }] as never);
    await sql`update kit_jobs set log = case when jsonb_array_length(log) >= 100 then log else log || ${entry}::jsonb end where id = any(${ids}::uuid[])`;
    return payload;
  };

export function agentStarts(app: FastifyInstance, deps: Deps) {
  const checks = checksOf(deps);
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const check = methods.includes("POST") ? checks.get(route.url) : undefined;
    if (!check) return;
    const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
    route.preHandler = [...list(route.preHandler), guard(check)];
    route.onSend = [...list(route.onSend), logged(deps.sql)];
  });
}
