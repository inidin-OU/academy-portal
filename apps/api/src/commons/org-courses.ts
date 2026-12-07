/**
 * Courses on request in an organisation (ADR 0161, 0166, 0251): its settings, a person's monthly
 * limit, the course factory's usage on its AI, and its knowledge sources as a person may read them.
 * What stayed of the old factory's organisation runs when it went (ADR 0253).
 */

import type { KnowledgeSearchHit, OrgCourseSettings } from "@academy/contracts";
import { costOf } from "../ai/gateway.js";
import { fellBackRow } from "../ai/fell-back.js";
import type { FellBack, Usage } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { KnowledgeViewer } from "../knowledge/access.js";
import { searchKnowledge } from "../knowledge/search.js";
import { tenantPeriodStartSql } from "../time/customer.js";

/** The organisation's settings for courses on request, the defaults where it set none. */
export async function orgCourseSettings(sql: Sql | Tx, tenantId: string): Promise<OrgCourseSettings> {
  const [row] = await sql<
    { requests: boolean; costCapEur: string; hardCapEur: string; downloads: boolean; perPersonMonth: number | null }[]
  >`
    select requests, cost_cap_eur, hard_cap_eur, downloads, per_person_month from org_course_settings where tenant_id = ${tenantId}
  `;
  return row
    ? {
        requests: row.requests,
        costCap: Number(row.costCapEur),
        hardCap: Number(row.hardCapEur),
        downloads: row.downloads,
        perPersonMonth: row.perPersonMonth,
      }
    : { requests: false, costCap: 0, hardCap: 6, downloads: false, perPersonMonth: null };
}

/**
 * Courses a person may still order at the organisation in its month (ADR 0166, 0535), by its limit; null:
 * no limit. Every course factory order of theirs this month counts, from the companion or directly,
 * unless it failed or was cancelled.
 */
export async function memberMonthLeft(
  sql: Sql | Tx,
  settings: OrgCourseSettings,
  tenantId: string,
  userId: string,
): Promise<number | null> {
  if (settings.perPersonMonth === null) return null;
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from kit_jobs j join kit_topics t on t.id = j.topic_id
    where j.kind = 'order' and t.tenant_id = ${tenantId} and j.owner_user_id = ${userId}
      and j.created_at >= ${tenantPeriodStartSql(sql, "month", tenantId)} and j.status not in ('failed', 'cancelled')
  `;
  return Math.max(0, settings.perPersonMonth - r!.n);
}

/** Refuses a person's order when the organisation's limit for this month is reached. */
export async function checkMemberMonth(
  sql: Sql | Tx,
  settings: OrgCourseSettings,
  tenantId: string,
  userId: string,
): Promise<void> {
  if ((await memberMonthLeft(sql, settings, tenantId, userId)) === 0)
    throw new HttpError(429, "month_limit", "the organisation's limit of courses a month is reached");
}

/** Who reads the organisation's knowledge: a person, with their rights (ADR 0020). */
export async function viewerFor(tx: Tx, userId: string): Promise<KnowledgeViewer> {
  const [u] = await tx<
    { admin: boolean; teach: boolean }[]
  >`select roles_can(roles, 'manageOrg') as admin, roles_can(roles, 'teach') as teach from users where id = ${userId}`;
  return { userId, mode: u?.admin ? "admin" : u?.teach ? "trainer" : "person" };
}

/** A question to the organisation's knowledge: its words, how many passages at most, and a course factory topic. */
export interface OrgPassagesAsk {
  query: string;
  limit: number;
  kitTopic?: { id: string; givenOnly: boolean };
}

/** The organisation's passages on a question, as the person may read them. */
export function orgPassages(
  sql: Sql,
  keyring: Keyring,
  reader: { tenantId: string; userId: string },
  ask: OrgPassagesAsk,
): Promise<KnowledgeSearchHit[]> {
  const { tenantId, userId } = reader;
  const { query, limit, kitTopic } = ask;
  return withTenant(sql, { tenantId, userId }, async (tx) =>
    searchKnowledge(tx, keyring, tenantId, {
      query,
      limit,
      viewer: await viewerFor(tx, userId),
      ...(kitTopic ? { kitTopic } : {}),
    }),
  );
}

/** A model call on the organisation's AI, on its usage; its cost. */
export async function recordOrgUsage(
  sql: Sql,
  e: {
    tenantId: string;
    userId: string | null;
    feature: string;
    purpose: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    /** Input the provider read from or wrote to its cache, at its own price (ADR 0418; it was left out before). */
    cache?: Pick<Usage, "cacheReadTokens" | "cacheWriteTokens" | "cacheReadShare">;
    servedBy?: {
      modelId: string;
      connectionId: string;
      inputPrice: number | null;
      outputPrice: number | null;
      cacheReadPrice?: number | null;
      cacheWritePrice?: number | null;
      /** The models given up before the answering one (ADR 0546). */
      fellBack?: FellBack[];
    };
    effort?: string | null;
    /** How long the call took (ADR 0545); left out: 0, as before. */
    latencyMs?: number;
  },
): Promise<number> {
  const usage: Usage = {
    inputTokens: e.inputTokens,
    outputTokens: e.outputTokens,
    cacheReadTokens: e.cache?.cacheReadTokens ?? 0,
    cacheWriteTokens: e.cache?.cacheWriteTokens ?? 0,
    cacheReadShare: e.cache?.cacheReadShare,
  };
  const cost = costOf(usage, e.servedBy);
  const fellBack = fellBackRow(e.servedBy?.fellBack);
  await sql`
    insert into ai_usage (tenant_id, user_id, feature, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, latency_ms, purpose, connection_id, model_id, cost_eur, served_by_platform, effort, fell_back)
    values (${e.tenantId}, ${e.userId}, ${e.feature}, 'organisation', ${e.model}, ${usage.inputTokens}, ${usage.outputTokens}, ${usage.cacheReadTokens}, ${usage.cacheWriteTokens}, ${Math.round(e.latencyMs ?? 0)}, ${e.purpose},
            ${e.servedBy?.connectionId ?? null}, ${e.servedBy?.modelId ?? null}, ${cost}, false, ${e.effort ?? null}, ${fellBack ? sql.json(fellBack as never) : null})
  `;
  return cost ?? 0;
}
