/** The read-only views of the AI set-up: the set-up itself, the languages it speaks, and what it served. */
import type { FastifyInstance } from "fastify";
import { AiUsageQuery, type AiUsageView, type SpeechLanguagesView } from "@academy/contracts";
import { chainFor, connections, inScope } from "../../ai/connections.js";
import { loadChains } from "../../ai/chains.js";
import { speechLanguages } from "../../ai/speech-languages.js";
import { parseBody } from "../../errors.js";
import { usageOf, usagePeriod } from "./usage.js";
import type { AiSetupContext } from "./context.js";

/** Registers the set-up, its speech languages and its usage, all with the side's read option. */
export function registerSetupOverview(app: FastifyInstance, ctx: AiSetupContext): void {
  const { sql, keys, side, p, view } = ctx;

  app.get(p, side.read, async (req) => view(side.scope(req)));

  /**
   * Which languages the assistants can speak on this side's AI (ADR 0238): those a provider reading
   * the companion's answers reads.
   */
  app.get(`${p}/speech-languages`, side.read, async (req): Promise<SpeechLanguagesView> => {
    const scope = side.scope(req);
    const chains = await loadChains(sql, keys, scope);
    return speechLanguages(chainFor(chains, "speech.companion"));
  });

  /**
   * What each provider served, per model and task, over the last days (ADR 0237): to see which
   * model a task really ran on (a live conversation's, for one), and what it took and cost. With it,
   * over the same period, the organisation's own fallbacks and total outages (ADR 0551): only its own
   * providers and its own tenant, codes only.
   */
  app.get(`${p}/usage`, side.read, async (req): Promise<AiUsageView> => {
    const { days } = parseBody(AiUsageQuery, req.query ?? {});
    const scope = side.scope(req);
    const { since, timeZone, found } = await inScope(sql, scope, async (tx) => {
      const period = await usagePeriod(tx, scope, days);
      const ids = (await connections(tx, scope)).map((c) => c.id);
      return { ...period, found: await usageOf(tx, scope, ids, period.since) };
    });
    return { days, since: since.toISOString(), timeZone, ...found };
  });
}
