/**
 * The analytics routes: video watch telemetry, one course's analytics for its trainers and the organisation's
 * overview with what its AI cost. Registered in parts on one app, sharing one context built per registration.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { WatchReport, type OrgOverview } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { tenantDaySql } from "../../time/customer.js";
import { fromConsole } from "../../db/console-schema.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { isStaff, requirePermission } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";
import { courseAnalytics } from "./course-analytics.js";
import { restricts } from "../../policy/person-rights.js";
import { CACHE_READ_SHARE, CACHE_WRITE_SHARE, ownAiUsage } from "../../ai/gateway.js";

export { completionProbability } from "./course-analytics.js";

const IdParams = z.object({ id: z.uuid() });

/** EUR per million tokens. */
type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * What calls without a recorded cost would have cost, by the prices the organisation and the platform
 * keep for their models (ADR 0418; AI_PRICES overrides); null for a model nobody priced, which then
 * counts as "without a price" instead of at some other model's price.
 */
export function estimateCost(
  u: { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number },
  prices: Record<string, ModelPrice>,
): number | null {
  const p = prices[u.model];
  if (!p) return null;
  return (
    (u.inputTokens * p.input +
      u.outputTokens * p.output +
      u.cacheReadTokens * p.cacheRead +
      u.cacheWriteTokens * p.cacheWrite) /
    1e6
  );
}

/** A model row's prices; cached input without its own price at the provider's usual share (as the gateway counts). */
function priceOf(m: {
  inputPrice: string | null;
  outputPrice: string | null;
  cacheReadPrice: string | null;
  cacheWritePrice: string | null;
}): ModelPrice | null {
  if (m.inputPrice === null || m.outputPrice === null) return null;
  const input = Number(m.inputPrice);
  return {
    input,
    output: Number(m.outputPrice),
    cacheRead: m.cacheReadPrice === null ? input * CACHE_READ_SHARE : Number(m.cacheReadPrice),
    cacheWrite: m.cacheWritePrice === null ? input * CACHE_WRITE_SHARE : Number(m.cacheWritePrice),
  };
}

/** The platform's chat models with their prices: the console's (ADR 0467), none without its schema. */
const platformChatModels = <T extends object>(sql: Sql) =>
  fromConsole<T>(
    sql,
    "ai_models",
    (db) => db`
    select model, input_price, output_price, cache_read_price, cache_write_price from platform.ai_models where kind = 'chat'`,
  );

/** The services and preHandler sets the analytics routes share, built once per registration. */
type AnalyticsContext = {
  sql: Sql;
  prices: Record<string, ModelPrice>;
  authed: { preHandler: FastifyInstance["authenticate"][] };
  instructors: { preHandler: FastifyInstance["authenticate"][] };
  admins: { preHandler: FastifyInstance["authenticate"][] };
};

/** The analytics routes: watch telemetry, a course's analytics and the organisation's overview, in this order. */
export async function analyticsRoutes(
  app: FastifyInstance,
  { sql, prices = {} }: { sql: Sql; prices?: Record<string, ModelPrice> },
) {
  const authed = { preHandler: [app.authenticate] };
  const instructors = { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const ctx: AnalyticsContext = { sql, prices, authed, instructors, admins };
  registerWatch(app, ctx);
  registerCourseAnalytics(app, ctx);
  registerOverview(app, ctx);
}

/** Video telemetry: which 5-second buckets the learner watched (drop-off and heatmaps). */
function registerWatch(app: FastifyInstance, { sql, authed }: AnalyticsContext) {
  app.put("/v1/learning-objects/:id/watch", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { buckets } = parseBody(WatchReport, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await catalog.learningObjectContext(tx, id, user.sub);
      if (!ctx || (!ctx.accessible && !isStaff(user))) throw notFound("learning object");
      if (ctx.learningObject.type !== "video")
        throw new HttpError(400, "not_video", "watch telemetry is only kept for videos");
      if (!buckets.length) return;
      // Nothing is collected about a person who restricted the evaluation of their learning (ADR 0293, 0297).
      if (await restricts(tx, user.sub, "evaluation")) return;
      await tx`
        insert into video_watch (tenant_id, user_id, learning_object_id, buckets)
        values (${user.tid}, ${user.sub}, ${id}, ${tx.array([...new Set(buckets)].sort((a, b) => a - b))}::int[])
        on conflict (user_id, learning_object_id) do update set
          buckets = array(select distinct b from unnest(video_watch.buckets || excluded.buckets) as b order by b),
          updated_at = now()
      `;
    });
    return { ok: true };
  });
}

/** One course's analytics for the trainers who teach it and the organisation's administrators. */
function registerCourseAnalytics(app: FastifyInstance, { sql, instructors }: AnalyticsContext) {
  app.get("/v1/analytics/courses/:id", instructors, async (req) => {
    const { id } = IdParams.parse(req.params);
    const analytics = await withTenant(sql, { tenantId: req.user.tid }, (tx) => courseAnalytics(tx, req.user, id));
    return { analytics };
  });
}

/** The organisation's overview for its administrators: counts, and what its AI use cost in 30 days. */
function registerOverview(app: FastifyInstance, { sql, prices, admins }: AnalyticsContext) {
  app.get("/v1/analytics/overview", admins, async (req) => {
    const overview = await withTenant(sql, { tenantId: req.user.tid }, async (tx): Promise<OrgOverview> => {
      const [counts] = await tx<{ learners: number; active: number; completions: number; courses: number }[]>`
        select
          (select count(*) from users where not (roles_can(roles, 'teach') or roles_can(roles, 'manageOrg')))::int as learners,
          (select count(distinct u) from (
             select user_id as u from lo_progress where updated_at > now() - interval '7 days'
             union all select user_id from quiz_attempts where created_at > now() - interval '7 days'
           ) x join users on users.id = x.u and not (roles_can(users.roles, 'teach') or roles_can(users.roles, 'manageOrg')))::int as active,
          (select count(*) from lo_progress where completed_at > now() - interval '30 days')::int as completions,
          (select count(*) from courses where status = 'published')::int as courses
      `;
      // What each call cost as the gateway recorded it at the time; for calls without a record, the prices
      // the organisation keeps for its models, then the platform's, never a fixed table.
      const usage = await tx<
        {
          feature: string;
          model: string;
          requests: number;
          recordedEur: number;
          unrecorded: number;
          inputTokens: number;
          outputTokens: number;
          cacheReadTokens: number;
          cacheWriteTokens: number;
        }[]
      >`
        select feature, model, count(*)::int as requests,
               coalesce(sum(cost_eur), 0)::float8 as recorded_eur, (count(*) filter (where cost_eur is null))::int as unrecorded,
               coalesce(sum(input_tokens) filter (where cost_eur is null), 0)::float8 as input_tokens,
               coalesce(sum(output_tokens) filter (where cost_eur is null), 0)::float8 as output_tokens,
               coalesce(sum(cache_read_tokens) filter (where cost_eur is null), 0)::float8 as cache_read_tokens,
               coalesce(sum(cache_write_tokens) filter (where cost_eur is null), 0)::float8 as cache_write_tokens
        from ai_usage where created_at > now() - interval '30 days' and ${ownAiUsage(tx)}
        group by feature, model
      `;
      type PriceRow = {
        model: string;
        inputPrice: string | null;
        outputPrice: string | null;
        cacheReadPrice: string | null;
        cacheWritePrice: string | null;
      };
      const known: Record<string, ModelPrice> = {};
      const platform = await platformChatModels<PriceRow>(sql);
      const own = await tx<
        PriceRow[]
      >`select model, input_price, output_price, cache_read_price, cache_write_price from ai_models where kind = 'chat'`;
      for (const m of [...platform, ...own]) {
        const p = priceOf(m);
        if (p) known[m.model] = p;
      }
      Object.assign(known, prices);
      const byFeature = new Map<
        string,
        { feature: string; requests: number; estimatedCost: number; unpricedRequests: number }
      >();
      for (const u of usage) {
        const f = byFeature.get(u.feature) ?? {
          feature: u.feature,
          requests: 0,
          estimatedCost: 0,
          unpricedRequests: 0,
        };
        f.requests += u.requests;
        f.estimatedCost += u.recordedEur;
        if (u.unrecorded) {
          const estimate = estimateCost(u, known);
          if (estimate === null) f.unpricedRequests += u.unrecorded;
          else f.estimatedCost += estimate;
        }
        byFeature.set(u.feature, f);
      }
      // Counted figures only: the conversations themselves are the person's alone (ADR 0138).
      const [quality] = await tx<{ grounded: number | null; helpful: number | null }[]>`
        select (sum(grounded)::float8 / nullif(sum(answers), 0)) as grounded,
               (sum(rated_up)::float8 / nullif(sum(rated_up + rated_down), 0)) as helpful
        from companion_stats where day > ${tenantDaySql(tx, req.user.tid)} - 30
      `;
      const features = [...byFeature.values()].sort((a, b) => b.estimatedCost - a.estimatedCost);
      return {
        learners: counts!.learners,
        activeLearners7d: counts!.active,
        completions30d: counts!.completions,
        courses: counts!.courses,
        ai: {
          requests30d: features.reduce((s, f) => s + f.requests, 0),
          estimatedCost30d: features.reduce((s, f) => s + f.estimatedCost, 0),
          unpricedRequests30d: features.reduce((s, f) => s + f.unpricedRequests, 0),
          byFeature: features,
          groundedRate: quality?.grounded ?? null,
          helpfulRate: quality?.helpful ?? null,
        },
      };
    });
    return { overview };
  });
}
