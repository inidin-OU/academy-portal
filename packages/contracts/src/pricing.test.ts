import { describe, expect, it } from "vitest";
import { calculateLearner, calculatePlan, costPerRequest, type PricingCosts } from "./pricing";

const costs: PricingCosts = {
  aiInputPerMillion: 0.4,
  aiOutputPerMillion: 2,
  requestInputTokens: 4000,
  requestOutputTokens: 600,
  companionRequestsPerLearner: 40,
  learnerRequestsHeavy: 300,
  deeplPerMillionChars: 20,
  charsPerTranslation: 800,
  translationsPerLearner: 30,
  serverBase: 300,
  storagePerGb: 0.02,
  deliveryPerGb: 0.005,
  livePerHour: 0.01,
  knowledgePerPage: 0.0005,
  supportPerHour: 40,
  paymentPercent: 2.7,
  paymentFixed: 0.25,
  vatPercent: 21,
  proFeaturesPerLearner: 0.3,
  proSupportPerLearner: 0.5,
  buffer: 3,
  targetMargin: 50,
};
const business = {
  monthlyCents: 44900,
  learners: 300,
  supportMinutes: 60,
  baseShareCents: 500,
  quotas: {
    knowledgeSources: 10,
    knowledgeDocuments: 10000,
    knowledgeMb: 10240,
    knowledgePages: 10000,
    mediaGb: 100,
    deliveryGb: 1000,
    liveHours: 500,
    liveRoomSize: 100,
    creativeRooms: 50,
    labPlaces: 25,
    labStorageGb: 50,
  },
};

describe("pricing calculation", () => {
  it("prices one companion request from tokens and model prices", () => {
    expect(costPerRequest(costs)).toBeCloseTo(0.0028, 6);
  });
  it("keeps the business plan above the target margin at three times the costs", () => {
    const r = calculatePlan(business, costs);
    expect(r.ai).toBeCloseTo(33.6, 1);
    // Media, knowledge and lab work all take storage.
    expect(r.infra).toBeCloseTo(23.2, 1);
    expect(r.margin!).toBeGreaterThan(75);
    expect(r.marginBuffered!).toBeGreaterThanOrEqual(50);
    expect(r.minPrice).toBeLessThanOrEqual(449);
    // Twice the AI price lowers the buffered margin.
    expect(calculatePlan(business, { ...costs, aiOutputPerMillion: 4 }).marginBuffered!).toBeLessThan(
      r.marginBuffered!,
    );
  });
  it("has no margin for a free plan and a positive one for Pro learners", () => {
    expect(calculatePlan({ ...business, monthlyCents: 0 }, costs).margin).toBeNull();
    const pro = calculateLearner(1889, 1, costs);
    expect(pro.margin!).toBeGreaterThan(75);
    expect(pro.marginBuffered!).toBeGreaterThan(50);
  });
});

import { scheduleCard } from "./pro";
describe("flashcard scheduling (SM-2)", () => {
  it("spaces good answers out and starts forgotten cards over", () => {
    let c = { ease: 2.5, intervalDays: 0, repetitions: 0 };
    c = scheduleCard(c, 5);
    expect(c).toMatchObject({ intervalDays: 1, repetitions: 1 });
    c = scheduleCard(c, 4);
    expect(c).toMatchObject({ intervalDays: 6, repetitions: 2 });
    c = scheduleCard(c, 4);
    expect(c.intervalDays).toBeGreaterThanOrEqual(15);
    const forgot = scheduleCard(c, 1);
    expect(forgot).toMatchObject({ intervalDays: 1, repetitions: 0 });
    expect(forgot.ease).toBeGreaterThanOrEqual(1.3);
  });
});
