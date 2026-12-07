import { describe, expect, it } from "vitest";
import { costOf } from "../src/ai/gateway.js";
import { FALLBACK_EFFORT_FACTOR, callEffort, callEstimate, outputTokens, usageStats } from "../src/kits/estimate.js";

const row = (feature: string, model: string, effort: string, n: number, output: number) => ({
  feature,
  model,
  effort,
  n,
  output,
  fresh: 20_000,
  read: 0,
  write: 0,
});

describe("the factory's estimate of a call (ADR 0418)", () => {
  it("learns from recorded usage how much longer answers get with more effort, and falls back where it can't tell", () => {
    const stats = usageStats([
      row("kit_write", "sonnet", "medium", 10, 10_000),
      row("kit_write", "sonnet", "high", 10, 18_000),
      row("kit_review", "opus", "medium", 8, 4_000),
      row("kit_review", "opus", "high", 6, 6_000),
      // Too few calls at low to count.
      row("kit_write", "sonnet", "low", 2, 1_000),
    ]);
    // The median of 1.8 and 1.5.
    expect(stats.factors.high).toEqual({ factor: 1.65, from: "usage", pairs: 2 });
    expect(stats.factors.low).toEqual({ factor: FALLBACK_EFFORT_FACTOR.low, from: "fallback", pairs: 0 });
    expect(stats.factors.medium.factor).toBe(1);
  });

  it("takes what the feature and model gave at that effort, else scales, else other models, else the guess", () => {
    const stats = usageStats([
      row("kit_write", "sonnet", "medium", 10, 10_000),
      row("kit_write", "sonnet", "high", 10, 15_000),
      row("kit_repair", "gpt", "", 6, 8_000),
    ]);
    expect(outputTokens(stats, "kit_write", "sonnet", "high", 16_000)).toEqual({ tokens: 15_000, from: "usage" });
    // xhigh isn't recorded: the best-known level (here medium or high, both ten calls), scaled by the fallback factor.
    expect(outputTokens(stats, "kit_write", "sonnet", "xhigh", 16_000).from).toBe("scaled");
    // A row without an effort counts as the task's usual one (medium for repairs).
    expect(outputTokens(stats, "kit_repair", "gpt", "medium", 16_000)).toEqual({ tokens: 8_000, from: "usage" });
    expect(outputTokens(stats, "kit_write", "opus", "medium", 16_000)).toEqual({
      tokens: 10_000,
      from: "other_models",
    });
    expect(outputTokens(stats, "kit_plan", "opus", "low", 24_000)).toEqual({
      tokens: 24_000 * FALLBACK_EFFORT_FACTOR.low,
      from: "guess",
    });
  });

  it("prices the stable part at the cache-write price first and the cache-read price while it is cached", () => {
    const price = { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 };
    const first = callEstimate(
      price,
      "anthropic",
      { prompt: 1_000, stable: 50_000, stableCached: false, output: 2_000 },
      "medium",
    );
    expect(first.input).toEqual({ fresh: 1_000, read: 0, write: 50_000 });
    expect(first.eur).toBeCloseTo((1_000 * 4 + 50_000 * 5 + 2_000 * 20) / 1e6, 10);
    const later = callEstimate(
      price,
      "anthropic",
      { prompt: 1_000, stable: 50_000, stableCached: true, output: 2_000 },
      "medium",
    );
    expect(later.eur).toBeCloseTo((1_000 * 4 + 50_000 * 0.4 + 2_000 * 20) / 1e6, 10);
    // Without cache prices: Anthropic's shares; OpenAI caches by itself at the input price; a short prefix isn't cached.
    expect(
      callEstimate(
        { input: 4, output: 20 },
        "anthropic",
        { prompt: 0, stable: 10_000, stableCached: false, output: 0 },
        "medium",
      ).eur,
    ).toBeCloseTo((10_000 * 5) / 1e6, 10);
    expect(
      callEstimate(
        { input: 2, output: 8 },
        "openai",
        { prompt: 0, stable: 10_000, stableCached: false, output: 0 },
        "medium",
      ).eur,
    ).toBeCloseTo((10_000 * 2) / 1e6, 10);
    expect(
      callEstimate(
        { input: 2, output: 8 },
        "openai",
        { prompt: 0, stable: 10_000, stableCached: true, output: 0 },
        "medium",
      ).eur,
    ).toBeCloseTo((10_000 * 0.2) / 1e6, 10);
    expect(
      callEstimate(
        { input: 2, output: 8 },
        "openai",
        { prompt: 0, stable: 500, stableCached: true, output: 0 },
        "medium",
      ).input,
    ).toEqual({ fresh: 500, read: 0, write: 0 });
  });

  it("thinks with the call's effort, the task's, the model's, then the default (OpenAI's own medium)", () => {
    expect(callEffort("write", "low", { vendor: "anthropic", effort: "high" }, "medium")).toBe("low");
    expect(callEffort("claims", undefined, { vendor: "anthropic", effort: "high" }, "medium")).toBe("low");
    expect(callEffort("write", undefined, { vendor: "anthropic", effort: "high" }, "medium")).toBe("high");
    expect(callEffort("write", undefined, { vendor: "anthropic", effort: null }, "xhigh")).toBe("xhigh");
    expect(callEffort("write", undefined, { vendor: "openai", effort: null }, "xhigh")).toBe("medium");
  });
});

describe("the recorded cost of a call (ADR 0418)", () => {
  it("prices cached input at the model's own cache prices, else the provider's shares", () => {
    const usage = { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 10_000, cacheWriteTokens: 2_000 };
    expect(costOf(usage, { inputPrice: 4, outputPrice: 20, cacheReadPrice: 0.2, cacheWritePrice: 6 })).toBeCloseTo(
      (1_000 * 4 + 10_000 * 0.2 + 2_000 * 6 + 100 * 20) / 1e6,
      10,
    );
    expect(costOf(usage, { inputPrice: 4, outputPrice: 20 })).toBeCloseTo(
      (1_000 * 4 + 10_000 * 0.4 + 2_000 * 5 + 100 * 20) / 1e6,
      10,
    );
    expect(costOf(usage, { inputPrice: null, outputPrice: 20 })).toBeNull();
  });
});
