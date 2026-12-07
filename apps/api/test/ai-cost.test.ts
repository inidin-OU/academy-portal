import { describe, expect, it } from "vitest";
import { costOf } from "../src/ai/gateway.js";

const servedBy = { modelId: "m", connectionId: "c", inputPrice: 10, outputPrice: 40 };

describe("what a call costs (ADR 0224)", () => {
  it("counts cached input at the provider's price for it, not at the full input price", () => {
    // 20,000 input tokens of which 15,000 came from the cache, 5,000 output.
    const usage = { inputTokens: 5_000, outputTokens: 5_000, cacheReadTokens: 15_000, cacheWriteTokens: 0 };
    expect(costOf(usage, servedBy)).toBeCloseTo((5_000 * 10 + 1_500 * 10 + 5_000 * 40) / 1_000_000, 6);
    // Gemini: a quarter; writing Anthropic's cache: a quarter more than input.
    expect(costOf({ ...usage, cacheReadShare: 0.25 }, servedBy)).toBeCloseTo(
      (5_000 * 10 + 3_750 * 10 + 5_000 * 40) / 1_000_000,
      6,
    );
    expect(
      costOf({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1_000 }, servedBy),
    ).toBeCloseTo((1_250 * 10) / 1_000_000, 6);
    expect(costOf(usage, { ...servedBy, inputPrice: null })).toBeNull();
  });
});
