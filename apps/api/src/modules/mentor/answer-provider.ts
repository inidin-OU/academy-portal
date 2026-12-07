import type { MentorScope } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { LlmProvider } from "../../ai/provider.js";
import type { AiRouter } from "../../ai/resolver.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { answerPurpose } from "./history-access.js";

/**
 * Who answers a turn (ADR 0109, 0509, 0513): the platform's AI for its own learners, else the
 * organisation's providers for the task. Answers from the knowledge have their own task, which takes
 * the companion's providers while it has none, except in the protection mode (ADR 0482): there only
 * a provider the organisation set for "Knowledge answers" itself answers them, never the platform's
 * AI and never one taken over from another task.
 */
export async function answerProvider(
  deps: { sql: Sql; gateway: AiGateway; router: AiRouter },
  turn: { scope: MentorScope; tenantId: string; at: Claims; platform: boolean },
): Promise<LlmProvider> {
  const purpose = answerPurpose(turn.scope);
  if (purpose === "chat.knowledge_answer" && (await protectionOn(deps.sql, turn.at.tid))) {
    const own = turn.platform || turn.tenantId !== turn.at.tid ? 0 : await ownProviders(deps.router, turn.tenantId);
    if (!own)
      throw new HttpError(
        409,
        "knowledge_protection_provider",
        "in the protection mode, questions about the knowledge are answered only by a provider your organisation set for knowledge answers",
      );
  }
  return turn.platform ? deps.gateway.platformProvider(purpose) : deps.gateway.providerFor(turn.tenantId, purpose);
}

/** Whether the organisation's knowledge is in the protection mode (ADR 0482). */
async function protectionOn(sql: Sql, tenantId: string): Promise<boolean> {
  const [t] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ on: boolean }[]>`select knowledge_protection = 'on' as on from tenants where id = ${tenantId}`,
  );
  return t?.on ?? false;
}

/** How many providers the organisation set for knowledge answers itself. */
async function ownProviders(router: AiRouter, tenantId: string): Promise<number> {
  const { chains } = await router.chains(tenantId);
  return chains.byPurpose["chat.knowledge_answer"]?.length ?? 0;
}
