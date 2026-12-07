import { z } from "zod";

/**
 * Pricing (ADR 0096): the organisation plans, the cost assumptions behind them and the learners'
 * settings, all kept in the database and edited under Platform → Pricing. The calculation below
 * is shared by the API and the operator page, so both show the same margins.
 */
export const PRICING_PLANS = ["free", "pro", "business", "enterprise"] as const;
export type PricingPlanKey = (typeof PRICING_PLANS)[number];

/**
 * Functions a plan includes beyond its quotas (ADR 0370), switched per plan in the admin console.
 * Like quotas, they only take effect while the plan is published.
 */
export const PLAN_FEATURES = ["own_mascot"] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

const count = z.int().min(0).max(100_000_000);
export const PlanQuotas = z.object({
  knowledgeSources: count,
  knowledgeDocuments: count,
  knowledgeMb: count,
  knowledgePages: count,
  mediaGb: count,
  deliveryGb: count,
  liveHours: count,
  liveRoomSize: count,
  creativeRooms: count,
  // The code lab (ADR 0201): places at once and storage of lab work. No hours (ADR 0215): time is
  // the course's or the class's, and an organisation's own nodes are its own.
  labPlaces: count,
  labStorageGb: count,
  // Courses the course factory makes for the organisation in a calendar month (ADR 0413); packs add runs beyond it.
  factoryRuns: count.optional(),
});
export type PlanQuotas = z.infer<typeof PlanQuotas>;
export const PricingPlanInput = z.object({
  monthlyCents: count,
  yearlyCents: count.nullable(),
  learners: count,
  extraLearnersCents: count.nullable(),
  supportMinutes: count,
  baseShareCents: count,
  quotas: PlanQuotas,
  published: z.boolean(),
});
export type PricingPlanInput = z.infer<typeof PricingPlanInput>;
export interface PricingPlan extends PricingPlanInput {
  key: PricingPlanKey;
  currency: string;
  updatedAt: string;
}

const eur = z.number().min(0).max(1_000_000);
/** The cost assumptions, in EUR (percentages as 0–100). */
export const PricingCosts = z.object({
  aiInputPerMillion: eur,
  aiOutputPerMillion: eur,
  requestInputTokens: count,
  requestOutputTokens: count,
  companionRequestsPerLearner: eur,
  learnerRequestsHeavy: eur,
  deeplPerMillionChars: eur,
  charsPerTranslation: count,
  translationsPerLearner: eur,
  /** The course factory's translations (ADR 0241, 0256): the sense check and a language course's rewriting, per million characters. */
  translationCheckPerMillionChars: eur.optional(),
  languageAdaptPerMillionChars: eur.optional(),
  serverBase: eur,
  storagePerGb: eur,
  deliveryPerGb: eur,
  livePerHour: eur,
  knowledgePerPage: eur,
  supportPerHour: eur,
  paymentPercent: z.number().min(0).max(100),
  paymentFixed: eur,
  vatPercent: z.number().min(0).max(100),
  proFeaturesPerLearner: eur,
  proSupportPerLearner: eur,
  buffer: z.number().min(0).max(20),
  targetMargin: z.number().min(0).max(100),
});
export type PricingCosts = z.infer<typeof PricingCosts>;
/**
 * The learners' side: the fair AI limit for everyone, what the platform's AI may cost in a day
 * altogether (not on the public price list), and Pro's gross prices (kept with Premium's settings).
 */
export const LearnerPricing = z.object({
  aiDailyRequests: z.int().min(0).max(10000),
  aiDailyBudgetEur: z.number().min(0).max(100000),
  monthCents: z.int().min(0).max(100000),
  yearCents: z.int().min(0).max(1000000).nullable(),
  trialDays: z.int().min(0).max(60),
  /** Minutes a day free learners and Pro may speak with the AI (conversation mode, ADR 0202); left out: unchanged. */
  voiceMinutesFree: z.int().min(0).max(600).optional(),
  voiceMinutesPro: z.int().min(0).max(600).optional(),
});
export type LearnerPricing = z.infer<typeof LearnerPricing>;

/**
 * Courses on request (ADR 0148, 0227): per size the gross price of a single course and its course
 * points, Pro's points per billing month, and Pro's discount on a course paid with money.
 */
const CourseSizePrice = z.object({ cents: z.int().min(0).max(100000), points: z.int().min(0).max(1000) });
export const CoursePricing = z.object({
  sizes: z.object({ short: CourseSizePrice, medium: CourseSizePrice, long: CourseSizePrice }),
  pointsMonth: z.int().min(0).max(1000),
  discountPercent: z.int().min(0).max(90),
});
export type CoursePricing = z.infer<typeof CoursePricing>;
/** What Pro pays in money for a course: the price less Pro's discount, in whole cents. */
export const proCourseCents = (cents: number, discountPercent: number) =>
  Math.round((cents * (100 - discountPercent)) / 100);

/** What the public may see: published plans, without the costs. */
export type PublicPricingPlan = Pick<
  PricingPlan,
  "key" | "currency" | "monthlyCents" | "yearlyCents" | "learners" | "extraLearnersCents" | "quotas"
>;

/**
 * Add-ons for organisations (ADR 0412). The keys are fixed by the code; the admin console keeps
 * their prices, plans and whether they are offered.
 */
export const ORGANISATION_ADDONS = [
  "lab_node",
  "storage_100gb",
  "factory_runs_25",
  "onboarding_team",
  "onboarding_business",
  "onboarding_enterprise",
  "consulting_hour",
  "subject_review_hour",
] as const;
export type OrganisationAddonKey = (typeof ORGANISATION_ADDONS)[number];
export type OrganisationAddonKind = "recurring" | "one_time" | "on_request";
/** What one unit adds to the organisation's quotas. */
export const AddonEffect = PlanQuotas.partial();
export type AddonEffect = z.infer<typeof AddonEffect>;
export const OrganisationAddonInput = z.object({
  monthlyCents: count.nullable(),
  yearlyCents: count.nullable(),
  onceCents: count.nullable(),
  effect: AddonEffect,
  plans: z.array(z.enum(PRICING_PLANS)).max(PRICING_PLANS.length),
  maxQuantity: z.int().min(1).max(1000),
  costCents: count,
  published: z.boolean(),
});
export type OrganisationAddonInput = z.infer<typeof OrganisationAddonInput>;
export interface OrganisationAddon extends OrganisationAddonInput {
  key: OrganisationAddonKey;
  kind: OrganisationAddonKind;
  currency: string;
  updatedAt: string;
}
/** What the public may see of a published add-on: its prices and plans, not its costs. */
export type PublicAddon = Pick<
  OrganisationAddon,
  "key" | "kind" | "currency" | "monthlyCents" | "yearlyCents" | "onceCents" | "plans" | "effect" | "maxQuantity"
>;

// ── The calculation ──

export interface PlanCalculation {
  ai: number;
  infra: number;
  support: number;
  payment: number;
  /** Direct costs per month today, and with the buffer applied to AI and infrastructure. */
  direct: number;
  directBuffered: number;
  /** Contribution margin in percent of the monthly price; null for a free plan. */
  margin: number | null;
  marginBuffered: number | null;
  /** The monthly price that meets the target margin with the buffer. */
  minPrice: number;
}

/** One AI request of the learning companion, in EUR. */
export const costPerRequest = (c: PricingCosts) =>
  (c.requestInputTokens * c.aiInputPerMillion + c.requestOutputTokens * c.aiOutputPerMillion) / 1_000_000;
export const costPerTranslation = (c: PricingCosts) => (c.charsPerTranslation * c.deeplPerMillionChars) / 1_000_000;
const payment = (c: PricingCosts, gross: number) => (gross > 0 ? (gross * c.paymentPercent) / 100 + c.paymentFixed : 0);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
/** The price p at which (p − payment(p) − costs) / p = target: p = (costs + fixed) / (1 − percent − target). */
const priceFor = (c: PricingCosts, costs: number) => {
  const left = 1 - c.paymentPercent / 100 - c.targetMargin / 100;
  return left > 0 ? Math.ceil(((costs + c.paymentFixed) / left) * 100) / 100 : Infinity;
};

/** An organisation plan per month: the companion for its learners, its quotas used in full, support and payment. */
export function calculatePlan(
  p: Pick<PricingPlanInput, "monthlyCents" | "learners" | "supportMinutes" | "baseShareCents" | "quotas">,
  c: PricingCosts,
): PlanCalculation {
  const price = p.monthlyCents / 100,
    q = p.quotas;
  const ai = p.learners * c.companionRequestsPerLearner * costPerRequest(c);
  const infra =
    p.baseShareCents / 100 +
    (q.mediaGb + q.knowledgeMb / 1024 + (q.labStorageGb ?? 0)) * c.storagePerGb +
    q.deliveryGb * c.deliveryPerGb +
    q.liveHours * c.livePerHour +
    q.knowledgePages * c.knowledgePerPage;
  const support = (p.supportMinutes / 60) * c.supportPerHour;
  const pay = payment(c, price);
  const direct = ai + infra + support + pay,
    directBuffered = c.buffer * (ai + infra) + support + pay;
  return {
    ai,
    infra,
    support,
    payment: pay,
    direct,
    directBuffered,
    margin: pct(price - direct, price),
    marginBuffered: pct(price - directBuffered, price),
    minPrice: priceFor(c, c.buffer * (ai + infra) + support),
  };
}

/** A learner per month (gross prices): heavy AI use, translations, and for Pro its functions and support. */
export function calculateLearner(grossCents: number | null, months: number, c: PricingCosts): PlanCalculation {
  const gross = (grossCents ?? 0) / 100,
    net = gross / (1 + c.vatPercent / 100) / months;
  const ai = c.learnerRequestsHeavy * costPerRequest(c) + c.translationsPerLearner * costPerTranslation(c);
  const infra = gross > 0 ? c.proFeaturesPerLearner : 0,
    support = gross > 0 ? c.proSupportPerLearner : 0;
  const pay = payment(c, gross) / months;
  const direct = ai + infra + support + pay,
    directBuffered = c.buffer * (ai + infra) + support + pay;
  const left = 1 - c.targetMargin / 100;
  return {
    ai,
    infra,
    support,
    payment: pay,
    direct,
    directBuffered,
    margin: pct(net - direct, net),
    marginBuffered: pct(net - directBuffered, net),
    minPrice:
      left > 0
        ? Math.ceil(((c.buffer * (ai + infra) + support + pay) / left) * (1 + c.vatPercent / 100) * months * 100) / 100
        : Infinity,
  };
}
