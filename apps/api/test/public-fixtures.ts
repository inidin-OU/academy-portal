/** Explicit, synthetic operator settings for feature tests. Never imported by installation/runtime code. */
import { createTestApp, type TestContext } from "./helpers.js";
import { forgetAiDailyLimit } from "../src/auth/premium.js";

/** Restore these single-operator test settings even when a scenario changes more than its price. */
async function preservePremium(ctx: TestContext): Promise<TestContext> {
  const sql = ctx.services.sql;
  const [row] = await sql<
    { snapshot: Record<string, unknown> }[]
  >`select to_jsonb(p) as snapshot from premium_settings p`;
  if (!row) throw new Error("Missing migrated premium settings");
  const columns = Object.keys(row.snapshot).filter((key) => key !== "id");
  if (!columns.every((key) => /^[a-z_]+$/.test(key))) throw new Error("Unexpected premium column");
  const names = columns.map((key) => `"${key}"`).join(", ");
  const close = ctx.close.bind(ctx);
  ctx.close = async () => {
    try {
      await sql.unsafe(
        `update premium_settings set (${names}) = (select ${names} from jsonb_populate_record(null::premium_settings, $1::text::jsonb))`,
        [JSON.stringify(row.snapshot)],
      );
      forgetAiDailyLimit();
    } finally {
      await close();
    }
  };
  return ctx;
}

export async function createPublicPremiumTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  return preservePremium(await createTestApp(...args));
}

export async function createPublicCommerceTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  const ctx = await preservePremium(await createPublicPlanTestApp(...args));
  await ctx.services.sql`update premium_settings set month_cents = 2000, year_cents = 20000`;
  return ctx;
}

/** Synthetic course/feature prices and point arithmetic, scoped to the feature suite. */
export async function createPublicCourseTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  const ctx = await preservePremium(await createPublicAiTestApp(...args));
  const sql = ctx.services.sql;
  type Prices = Record<string, { points: number; cents: number }>;
  const features = await sql<
    { key: string; prices: Prices; published: boolean }[]
  >`select key, prices, published from course_features`;
  const [caps] = await sql<
    { value: Record<string, number> }[]
  >`select value from platform_settings where key = 'courseCostCaps'`;
  await sql`insert into platform_settings (key, value) values ('courseCostCaps', ${sql.json({ proSoftEur: 4, proHardEur: 8, blockEur: 2 })})
    on conflict (key) do update set value = excluded.value`;
  await sql`update premium_settings set month_cents = 2000, year_cents = 20000, course_points_month = 40,
    course_discount_percent = 20, course_prices = ${sql.json({ short: { points: 10, cents: 1000 }, medium: { points: 20, cents: 2000 }, long: { points: 40, cents: 3000 } })}`;
  for (const feature of features) {
    const points = feature.key === "read_aloud" ? [1, 3, 5] : feature.key === "audio_narrated" ? [3, 5, 9] : [4, 8, 12];
    const prices = Object.fromEntries(
      ["short", "medium", "long"].map((size, i) => [size, { points: points[i]!, cents: (i + 1) * 200 }]),
    );
    await sql`update course_features set prices = ${sql.json(prices)} where key = ${feature.key}`;
  }
  const close = ctx.close.bind(ctx);
  ctx.close = async () => {
    try {
      if (caps) await sql`update platform_settings set value = ${sql.json(caps.value)} where key = 'courseCostCaps'`;
      else await sql`delete from platform_settings where key = 'courseCostCaps'`;
      for (const feature of features)
        await sql`update course_features set prices = ${sql.json(feature.prices)}, published = ${feature.published} where key = ${feature.key}`;
    } finally {
      await close();
    }
  };
  return ctx;
}

/** Kit scenarios authorise a synthetic per-job budget; explicitly supplied limits always win. */
export function withTestKitBudget(method: string, url: string, payload?: object): object | undefined {
  return payload && method === "POST" && /\/(?:plan|paths|blocks\/[^/]+\/jobs)$/.test(url)
    ? { costCap: 7, ...payload }
    : payload;
}

/** Translation prices belong to this scenario and are restored when its app closes. */
export async function createPublicTranslationTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  const ctx = await createTestApp(...args);
  const sql = ctx.services.sql;
  const [original] = await sql<{ costs: Record<string, number> }[]>`select costs from pricing_costs`;
  if (!original) {
    await ctx.close();
    throw new Error("Synthetic translation fixture requires migrated cost settings");
  }
  await sql`update pricing_costs set costs = ${sql.json({ ...original.costs, deeplPerMillionChars: 40, translationCheckPerMillionChars: 2, languageAdaptPerMillionChars: 6 })}`;
  const close = ctx.close.bind(ctx);
  ctx.close = async () => {
    try {
      await sql`update pricing_costs set costs = ${sql.json(original.costs)}`;
    } finally {
      await close();
    }
  };
  return ctx;
}

/** Small round values selected solely for arithmetic and quota test cases, not a price recommendation. */
export const SYNTHETIC_PLANS = {
  free: { monthly: 0, yearly: null, learners: 20 },
  pro: { monthly: 1000, yearly: 10000, learners: 80 },
  business: { monthly: 2000, yearly: 20000, learners: 250 },
  enterprise: { monthly: 4000, yearly: 40000, learners: 900 },
} as const;

/** A configured test catalogue, still unpublished until a test explicitly publishes an offer. */
export async function createPublicPlanTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  const ctx = await createTestApp(...args);
  const sql = ctx.services.sql;
  type Plan = {
    key: keyof typeof SYNTHETIC_PLANS;
    monthlyCents: number;
    yearlyCents: number | null;
    extraLearnersCents: number | null;
    learners: number;
    quotas: Record<string, number>;
    published: boolean;
  };
  type Addon = {
    key: string;
    monthlyCents: number | null;
    yearlyCents: number | null;
    onceCents: number | null;
    effect: Record<string, number>;
    published: boolean;
  };
  const plans = await sql<
    Plan[]
  >`select key, monthly_cents, yearly_cents, extra_learners_cents, learners, quotas, published from pricing_plans`;
  const addons = await sql<
    Addon[]
  >`select key, monthly_cents, yearly_cents, once_cents, effect, published from organisation_addons`;
  for (const plan of plans) {
    const values = SYNTHETIC_PLANS[plan.key];
    const quotas = Object.fromEntries(
      Object.keys(plan.quotas).map((key) => [key, key === "factoryRuns" ? (plan.key === "free" ? 2 : 5) : 40]),
    );
    await sql`update pricing_plans set monthly_cents = ${values.monthly}, yearly_cents = ${values.yearly},
      extra_learners_cents = ${plan.key === "free" ? null : 100}, learners = ${values.learners},
      quotas = ${sql.json(quotas)} where key = ${plan.key}`;
  }
  for (const addon of addons) {
    const effect =
      addon.key === "storage_100gb" ? { mediaGb: 100 } : addon.key === "factory_runs_25" ? { factoryRuns: 25 } : {};
    await sql`update organisation_addons set monthly_cents = ${addon.monthlyCents === null ? null : 250},
      yearly_cents = ${addon.yearlyCents === null ? null : 2500}, once_cents = ${addon.onceCents === null ? null : 500},
      effect = ${sql.json(effect)} where key = ${addon.key}`;
  }
  const close = ctx.close.bind(ctx);
  let closed = false;
  ctx.close = async () => {
    if (closed) return;
    closed = true;
    try {
      for (const plan of plans)
        await sql`update pricing_plans set monthly_cents = ${plan.monthlyCents}, yearly_cents = ${plan.yearlyCents},
          extra_learners_cents = ${plan.extraLearnersCents}, learners = ${plan.learners}, quotas = ${sql.json(plan.quotas)},
          published = ${plan.published} where key = ${plan.key}`;
      for (const addon of addons)
        await sql`update organisation_addons set monthly_cents = ${addon.monthlyCents}, yearly_cents = ${addon.yearlyCents},
          once_cents = ${addon.onceCents}, effect = ${sql.json(addon.effect)}, published = ${addon.published} where key = ${addon.key}`;
    } finally {
      await close();
    }
  };
  return ctx;
}

/** An AI-enabled test operator. A fresh public installation keeps all these allowances at zero. */
export async function createPublicAiTestApp(...args: Parameters<typeof createTestApp>): Promise<TestContext> {
  const ctx = await createTestApp(...args);
  const sql = ctx.services.sql;
  const [original] = await sql<
    {
      aiDailyRequests: number;
      aiDailyBudgetEur: string;
      voiceMinutesFree: number;
      voiceMinutesPro: number;
    }[]
  >`select ai_daily_requests, ai_daily_budget_eur, voice_minutes_free, voice_minutes_pro from premium_settings`;
  if (!original) {
    await ctx.close();
    throw new Error("Synthetic AI fixture requires the migrated premium settings row");
  }
  await sql`update premium_settings set ai_daily_requests = 60, ai_daily_budget_eur = 1000,
    voice_minutes_free = 12, voice_minutes_pro = 120`;
  forgetAiDailyLimit();
  const close = ctx.close.bind(ctx);
  let closed = false;
  ctx.close = async () => {
    if (closed) return;
    closed = true;
    try {
      await sql`update premium_settings set ai_daily_requests = ${original.aiDailyRequests},
        ai_daily_budget_eur = ${original.aiDailyBudgetEur}, voice_minutes_free = ${original.voiceMinutesFree},
        voice_minutes_pro = ${original.voiceMinutesPro}`;
      forgetAiDailyLimit();
    } finally {
      await close();
    }
  };
  return ctx;
}
