import type { FastifyInstance } from "fastify";
import {
  type CoursePricing,
  type LearnerPricing,
  type PlanQuotas,
  type PricingPlanKey,
  type PublicAddon,
  type PublicPricingPlan,
} from "@academy/contracts";
import { addonCatalogue, publicAddon } from "../../billing/addons.js";
import { coursePricing } from "../../companion/orders.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";

interface PlanRow {
  key: PricingPlanKey;
  monthlyCents: number;
  yearlyCents: number | null;
  currency: string;
  learners: number;
  extraLearnersCents: number | null;
  supportMinutes: number;
  baseShareCents: number;
  quotas: PlanQuotas;
  published: boolean;
  updatedAt: Date;
}

async function learnerPricing(sql: Sql): Promise<LearnerPricing> {
  const [s] = await sql<
    {
      aiDailyRequests: number;
      aiDailyBudgetEur: string;
      monthCents: number;
      yearCents: number | null;
      trialDays: number;
      voiceMinutesFree: number;
      voiceMinutesPro: number;
    }[]
  >`
    select ai_daily_requests, ai_daily_budget_eur, month_cents, year_cents, trial_days, voice_minutes_free, voice_minutes_pro from premium_settings`;
  return {
    aiDailyRequests: s!.aiDailyRequests,
    aiDailyBudgetEur: Number(s!.aiDailyBudgetEur),
    monthCents: s!.monthCents,
    yearCents: s!.yearCents,
    trialDays: s!.trialDays,
    voiceMinutesFree: s!.voiceMinutesFree,
    voiceMinutesPro: s!.voiceMinutesPro,
  };
}

/**
 * The public price list (ADR 0096): the published plans, the learners' prices and the prices of
 * courses on request (ADR 0227). The admin console keeps them in the database (ADR 0264).
 */
export async function pricingRoutes(app: FastifyInstance, { sql }: { sql: Sql; config: Config }) {
  /** The learners' prices and limit as the price list shows them: the platform's own AI budget stays inside. */
  const publicLearnerPricing = async () => {
    const { aiDailyBudgetEur: _budget, ...shown } = await learnerPricing(sql);
    return shown;
  };

  /** The published price list: no costs, no unpublished plans. Signed in (ADR 0337); the website shows prices from the database. */
  // `plans` are the published ones, bookable and with their quotas in force. `guide` holds every plan's announced
  // prices for the pricing page, so it can show them while no plan is published yet, as in the beta (ADR 0227).
  app.get(
    "/v1/pricing",
    { preHandler: [app.authenticateAccount] },
    async (
      _req,
      reply,
    ): Promise<{
      plans: PublicPricingPlan[];
      guide: PublicPricingPlan[];
      learner: Omit<LearnerPricing, "aiDailyBudgetEur">;
      courses: CoursePricing;
      addons: PublicAddon[];
    }> => {
      reply.header("cache-control", "private, max-age=300");
      const rows = await sql<PlanRow[]>`select * from pricing_plans order by position`;
      const plans = rows.map((p) => ({
        key: p.key,
        currency: p.currency,
        monthlyCents: p.monthlyCents,
        yearlyCents: p.yearlyCents,
        learners: p.learners,
        extraLearnersCents: p.extraLearnersCents,
        quotas: p.quotas,
      }));
      // The add-ons for organisations the console offers (ADR 0412), with their prices; never their costs.
      const addons = (await addonCatalogue(sql)).filter((a) => a.published).map(publicAddon);
      return {
        plans: plans.filter((_, i) => rows[i]!.published),
        guide: plans,
        learner: await publicLearnerPricing(),
        courses: await coursePricing(sql),
        addons,
      };
    },
  );
}
