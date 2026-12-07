import type { Redis } from "ioredis";
import { requireAiForUser, type AiUse } from "../policy/learner.js";
import type { AiChatPurpose, AiChatRole, AiPurpose } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { LlmProvider, ServedBy, Usage } from "./provider.js";
import type { RunInfo } from "./run-info.js";
import { fellBackRow } from "./fell-back.js";
import { IBAN, replacePhones } from "./phones.js";
import { currentRegion } from "./region-scope.js";
import type { LlmResolver, PlatformLlm } from "./resolver.js";
import { tenantPeriodStartSql } from "../time/customer.js";

export interface GatewayLimits {
  /** Tokens (input + output) a tenant may use per day, the organisation's day in its zone (ADR 0535). */
  dailyTokenBudget: number;
  /** Mentor requests one user may make per minute. */
  userRequestsPerMinute: number;
}

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
/**
 * PII minimisation before text leaves the platform (HLD §10.3): e-mail addresses, IBANs and phone
 * numbers are masked. Phone numbers by the one detector the documents use too (ADR 0506): codes such
 * as "TV-GP-20261128-01" and dates keep their text, a number right after them is still masked.
 */
export function redact(text: string, region = currentRegion()): string {
  return replacePhones(text.replace(EMAIL, "[email]").replace(IBAN, "[iban]"), "[phone]", { region }).text;
}

/** The purpose each recorded feature belongs to (ADR 0109), for the cost records. */
const FEATURE_PURPOSE: Record<string, AiPurpose> = {
  mentor: "chat.companion",
  companion_memory: "chat.memory",
  companion_summary: "chat.memory",
  companion_plan: "chat.companion",
  companion_match: "chat.companion",
  companion_placement: "chat.companion",
  practice: "chat.practice",
  flashcards: "chat.flashcards",
  speech_translation: "chat.translate",
  content_check: "chat.safety",
  media_check: "chat.safety",
  language_placement: "chat.practice",
  language_learned: "chat.practice",
  knowledge_analysis: "chat.knowledge",
  knowledge_picture: "chat.knowledge",
  knowledge_taxonomy: "chat.knowledge",
  knowledge_classify: "chat.knowledge",
  knowledge_conflict: "chat.knowledge",
  knowledge_people: "chat.knowledge",
  knowledge_structure: "chat.knowledge",
  course_lesson: "chat.course",
  lesson_revision: "chat.course",
  qa_draft: "chat.assist",
  video_script: "chat.assist",
  canvas_plan: "chat.canvas",
  slide_assistant: "chat.assist",
  knowledge_embedding: "embeddings",
  lab_workplace: "lab.workplace",
};

/**
 * The organisation's own AI use, as a condition on `ai_usage` (ADR 0313): what its own providers
 * served. A free learner's calls on the platform's models are the platform's; of the rows from
 * before it was recorded who served a call, its own accounts' ones count.
 */
export const ownAiUsage = (tx: Tx | Sql) =>
  tx`coalesce(not ai_usage.served_by_platform, not exists (select 1 from users x where x.id = ai_usage.user_id and x.external))`;

/** What a cached input token costs of the input price (OpenAI, Anthropic), and writing Anthropic's cache. */
export const CACHE_READ_SHARE = 0.1;
export const CACHE_WRITE_SHARE = 1.25;

/**
 * Euros a call cost at its model's prices (per million tokens); null when a price is unknown.
 * Cached input at the provider's price for it: a call that repeats a long beginning costs less (ADR 0224).
 * A model with its own cache prices (ADR 0418) is charged those; else the provider's usual share
 * of the input price (a tenth to read, Gemini a quarter; 1.25 to write Anthropic's cache).
 */
export function costOf(
  usage: Usage,
  servedBy?: Pick<ServedBy, "inputPrice" | "outputPrice" | "cacheReadPrice" | "cacheWritePrice">,
): number | null {
  if (!servedBy || servedBy.inputPrice === null) return null;
  const read = servedBy.cacheReadPrice ?? servedBy.inputPrice * (usage.cacheReadShare ?? CACHE_READ_SHARE);
  const write = servedBy.cacheWritePrice ?? servedBy.inputPrice * CACHE_WRITE_SHARE;
  return (
    (usage.inputTokens * servedBy.inputPrice +
      usage.cacheReadTokens * read +
      usage.cacheWriteTokens * write +
      usage.outputTokens * (servedBy.outputPrice ?? 0)) /
    1_000_000
  );
}

/**
 * Policy around every model call: the organisation's models or the platform's per purpose and
 * account (ADR 0109), per-user rate limits, per-tenant daily token budgets, and a usage record
 * for cost attribution and audit.
 */
export class AiGateway {
  constructor(
    readonly llm: LlmResolver,
    readonly platform: PlatformLlm,
    private readonly sql: Sql,
    private readonly redis: Redis,
    private readonly limits: GatewayLimits,
  ) {}

  /** The organisation's models for a purpose; 409 ai_not_connected when it connected none. */
  async providerFor(
    tenantId: string,
    purpose: AiChatPurpose = "chat.default",
    role?: AiChatRole,
  ): Promise<LlmProvider> {
    const provider = await this.llm.forTenant(tenantId, purpose, role);
    if (!provider) throw new HttpError(409, "ai_not_connected", "connect a language model under Admin → Integrations");
    return provider;
  }

  /** The platform's models for a purpose (its own learners, Pro); 409 platform_ai_off when it isn't on. */
  async platformProvider(purpose: AiChatPurpose = "chat.companion", role?: AiChatRole): Promise<LlmProvider> {
    const provider = await this.platform.get(purpose, role);
    if (!provider) throw new HttpError(409, "platform_ai_off", "the platform's AI is switched off");
    return provider;
  }

  /**
   * Throws 429 when the user is over the rate limit or the tenant over today's budget, and 403 when
   * the learner policy closes this use to them (ADR 0216, 0217): "learning" for the ways made for
   * minors too, "placement" for placement tests; anything else stays closed to minors.
   */
  async admit(tenantId: string, userId: string, use: AiUse = "general"): Promise<void> {
    await requireAiForUser(this.sql, userId, use);
    const key = `ai:rpm:${userId}:${Math.floor(Date.now() / 60_000)}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 120);
    if (count > this.limits.userRequestsPerMinute) {
      throw new HttpError(429, "rate_limited", "too many mentor requests; try again in a minute");
    }
    await this.admitTenant(tenantId);
  }

  /**
   * Throws 429 when the tenant is over today's budget (background work, which no person waits for). Today is the
   * organisation's day in its own zone (ADR 0535, stage 2), found in the same statement: no extra round trip.
   */
  async admitTenant(tenantId: string): Promise<void> {
    const [row] = await withTenant(
      this.sql,
      { tenantId },
      (tx) => tx<{ used: number; budget: number | null; spentEur: number; budgetEur: number | null }[]>`
      select coalesce(sum(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0)::bigint::float8 as used,
        (select ai_daily_token_budget::float8 from tenants where id = ${tenantId}) as budget,
        coalesce(sum(cost_eur), 0)::float8 as spent_eur,
        (select ai_daily_budget_eur::float8 from tenants where id = ${tenantId}) as budget_eur
      from ai_usage where created_at >= ${tenantPeriodStartSql(tx, "day", tenantId)} and ${ownAiUsage(tx)}
    `,
    );
    // What the platform's AI served its free learners is the platform's, under its own daily limits
    // (`admitPlatformAi`, ADR 0313): it doesn't use up the organisation's budget (or the personal
    // academy's, where free learners' companion turns are kept, ADR 0340).
    // An organisation's own budget (set by a platform operator) wins over the server-wide one; in
    // euros, when set, speech counts too (it has no tokens, ADR 0202).
    if (
      (row?.used ?? 0) >= (row?.budget ?? this.limits.dailyTokenBudget) ||
      (row?.budgetEur != null && (row?.spentEur ?? 0) >= row.budgetEur)
    ) {
      throw new HttpError(429, "budget_exhausted", "your organisation has used today's AI budget");
    }
  }

  async record(entry: {
    tenantId: string;
    userId: string | null;
    feature: string;
    /** Who served it: the organisation's model's provider name, `platform:<vendor>` for the platform's, or another service (e.g. `embeddings:<host>`). */
    provider: string;
    model: string;
    usage: Usage;
    latencyMs: number;
    stopReason: string | null;
    /** The connection and model that answered, when a purpose's models were asked (ADR 0109). */
    servedBy?: ServedBy;
    /** The effort the call thought with (ADR 0418). */
    effort?: string | null;
    /** How the model was asked (ADR 0510); a routed call brings it in servedBy. */
    run?: RunInfo;
  }): Promise<void> {
    const cost = costOf(entry.usage, entry.servedBy);
    const run = entry.run ?? entry.servedBy?.run;
    // The platform's AI served it (ADR 0313): such a call is the platform's, not part of the organisation's usage.
    const platform = entry.provider.startsWith("platform:");
    // The models given up before this one, as codes (ADR 0546); the record of the answer that came, nothing counted twice.
    const fellBack = fellBackRow(entry.servedBy?.fellBack);
    await withTenant(
      this.sql,
      { tenantId: entry.tenantId },
      (tx) => tx`
      insert into ai_usage (tenant_id, user_id, feature, provider, model, input_tokens, output_tokens,
                            cache_read_tokens, cache_write_tokens, latency_ms, stop_reason, purpose, connection_id, model_id, cost_eur, served_by_platform, effort,
                            prompt_version, schema_version, request_params, fell_back)
      values (${entry.tenantId}, ${entry.userId}, ${entry.feature}, ${entry.provider}, ${entry.model},
              ${entry.usage.inputTokens}, ${entry.usage.outputTokens}, ${entry.usage.cacheReadTokens},
              ${entry.usage.cacheWriteTokens}, ${entry.latencyMs}, ${entry.stopReason}, ${FEATURE_PURPOSE[entry.feature] ?? null},
              ${entry.servedBy?.connectionId ?? null}, ${entry.servedBy?.modelId ?? null}, ${cost}, ${platform}, ${entry.effort ?? null},
              ${run?.prompt ?? null}, ${run?.schema ?? null}, ${run ? tx.json(run.params as never) : null},
              ${fellBack ? tx.json(fellBack as never) : null})
    `,
    );
  }
}
