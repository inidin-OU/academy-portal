import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aiDailyLimit, forgetAiDailyLimit } from "../src/auth/premium.js";
import { coursePricing } from "../src/companion/orders.js";
import { bearer, createTestApp, platformAccountSession, type TestContext } from "./helpers.js";

let ctx: TestContext;
type Row = Record<string, unknown>;
let plans: Row[], costs: Row, learner: Row;
const IP = "198.51.100.91";
/** The price list, for signed-in people (ADR 0337). */
let viewer: { token: string };
const pricing = () =>
  ctx.app.inject({ method: "GET", url: "/v1/pricing", remoteAddress: IP, headers: bearer(viewer.token) });

beforeAll(async () => {
  ctx = await createTestApp();
  viewer = await platformAccountSession(ctx);
  plans = await ctx.services.sql<
    Row[]
  >`select key, monthly_cents, yearly_cents, learners, extra_learners_cents, base_share_cents, published from pricing_plans order by position`;
  costs = (await ctx.services.sql<Row[]>`select costs from pricing_costs`)[0]!;
  learner = (
    await ctx.services.sql<
      Row[]
    >`select ai_daily_requests, month_cents, year_cents, course_prices, course_points_month, course_discount_percent from premium_settings`
  )[0]!;
}, 60000);
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: put the seeded pricing back.
  const sql = ctx.services.sql;
  for (const p of plans)
    await sql`update pricing_plans set monthly_cents = ${p.monthlyCents as number}, published = ${p.published as boolean} where key = ${p.key as string}`;
  await sql`update premium_settings set ai_daily_requests = ${learner.aiDailyRequests as number}, course_prices = ${sql.json(learner.coursePrices as never)},
    course_discount_percent = ${learner.courseDiscountPercent as number}`;
  forgetAiDailyLimit();
  await ctx.close();
});

describe("pricing in the database", () => {
  it("holds the seeded plans, costs and learner settings", async () => {
    expect(plans.map((p) => p.key)).toEqual(["free", "pro", "business", "enterprise"]);
    expect(plans.find((p) => p.key === "business")).toMatchObject({
      monthlyCents: 0,
      learners: 0,
      extraLearnersCents: 0,
      published: false,
    });
    expect(costs.costs).toMatchObject({ buffer: 0, targetMargin: 0, deeplPerMillionChars: 0 });
    expect(learner).toMatchObject({ aiDailyRequests: 0, monthCents: 0, yearCents: 0 });
    // Courses on request (ADR 0227): Kompakt, Standard, Intensiv; Pro's points and discount.
    expect(await coursePricing(ctx.services.sql)).toEqual({
      sizes: {
        short: { cents: 0, points: 0 },
        medium: { cents: 0, points: 0 },
        long: { cents: 0, points: 0 },
      },
      pointsMonth: 0,
      discountPercent: 0,
    });
  });

  it("takes what the admin console writes into effect", async () => {
    // The admin console writes the rows directly (ADR 0264).
    const sql = ctx.services.sql;
    await sql`update pricing_plans set monthly_cents = 1000, published = true where key = 'pro'`;
    await sql`update premium_settings set ai_daily_requests = 80,
      course_prices = ${sql.json({ ...(learner.coursePrices as object), medium: { cents: 2000, points: 20 } } as never)}, course_discount_percent = 15`;
    forgetAiDailyLimit();
    expect(await aiDailyLimit(sql)).toBe(80);
    // The public price list shows published plans only, without costs.
    const pub = (await pricing()).json();
    expect(pub.plans.map((p: { key: string }) => p.key)).toEqual(["pro"]);
    expect(pub.plans[0]).toMatchObject({ monthlyCents: 1000 });
    expect(pub.plans[0]).not.toHaveProperty("supportMinutes");
    expect(pub.guide.map((p: { key: string }) => p.key)).toEqual(["free", "pro", "business", "enterprise"]);
    expect(pub.guide[2]).toMatchObject({ monthlyCents: 0, extraLearnersCents: 0 });
    expect(pub.guide[2]).not.toHaveProperty("baseShareCents");
    expect(pub).not.toHaveProperty("costs");
    expect(pub.learner).toMatchObject({ aiDailyRequests: 80, monthCents: 0 });
    expect(pub.learner).not.toHaveProperty("aiDailyBudgetEur");
    expect(pub.courses).toMatchObject({ sizes: { medium: { cents: 2000 } }, pointsMonth: 0, discountPercent: 15 });
  });

  it("lists the add-ons for organisations the console offers, without their costs (ADR 0412)", async () => {
    const sql = ctx.services.sql;
    const seeded = await sql<
      { key: string; kind: string; monthlyCents: number | null; onceCents: number | null; published: boolean }[]
    >`
      select key, kind, monthly_cents, once_cents, published from organisation_addons order by position`;
    // The seeded prices; nothing is offered until the console publishes it.
    expect(seeded.map((a) => [a.key, a.kind, a.monthlyCents ?? a.onceCents])).toEqual([
      ["lab_node", "recurring", 0],
      ["storage_100gb", "recurring", 0],
      ["factory_runs_25", "one_time", 0],
      ["onboarding_team", "one_time", 0],
      ["onboarding_business", "one_time", 0],
      ["onboarding_enterprise", "on_request", null],
      ["consulting_hour", "on_request", 0],
      ["subject_review_hour", "on_request", 0],
    ]);
    expect(seeded.every((a) => !a.published)).toBe(true);
    expect((await pricing()).json().addons).toEqual([]);
    await sql`update organisation_addons set published = true where key = 'lab_node'`;
    try {
      const [addon] = (await pricing()).json().addons;
      expect(addon).toMatchObject({
        key: "lab_node",
        kind: "recurring",
        monthlyCents: 0,
        yearlyCents: 0,
        plans: ["business", "enterprise"],
      });
      expect(addon).not.toHaveProperty("costCents");
    } finally {
      await sql`update organisation_addons set published = false where key = 'lab_node'`;
    }
  });
});
