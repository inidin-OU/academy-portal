import { describe, expect, it } from "vitest";
import { BKT_DEFAULTS, type BktParams } from "../src/adaptive/bkt.js";
import { fitBkt, logLikelihood } from "../src/adaptive/fit.js";

/** Deterministic PRNG so the test is reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

function simulate(p: BktParams, learners: number, length: number, seed: number): boolean[][] {
  const r = rng(seed);
  return Array.from({ length: learners }, () => {
    let known = r() < p.init;
    return Array.from({ length }, () => {
      const correct = known ? r() >= p.slip : r() < p.guess;
      if (!known && r() < p.learn) known = true;
      return correct;
    });
  });
}

describe("BKT parameter fitting (EM)", () => {
  it("recovers the parameters that generated the data", () => {
    const truth: BktParams = { init: 0.35, learn: 0.18, slip: 0.08, guess: 0.22 };
    const data = simulate(truth, 600, 15, 42);
    const { params, iterations } = fitBkt(data);
    expect(params.init).toBeCloseTo(truth.init, 1);
    expect(params.learn).toBeCloseTo(truth.learn, 1);
    expect(params.slip).toBeCloseTo(truth.slip, 1);
    expect(params.guess).toBeCloseTo(truth.guess, 1);
    expect(iterations).toBeGreaterThan(1);
  });

  it("predicts held-out learners better than the defaults", () => {
    const truth: BktParams = { init: 0.6, learn: 0.05, slip: 0.2, guess: 0.1 };
    const fitted = fitBkt(simulate(truth, 400, 10, 7)).params;
    const heldOut = simulate(truth, 200, 10, 99);
    expect(logLikelihood(heldOut, fitted)).toBeGreaterThan(logLikelihood(heldOut, BKT_DEFAULTS));
  });

  it("stays within plausible bounds on degenerate data", () => {
    const allCorrect = Array.from({ length: 50 }, () => Array<boolean>(8).fill(true));
    const { params } = fitBkt(allCorrect);
    expect(params.guess).toBeLessThanOrEqual(0.4);
    expect(params.slip).toBeGreaterThanOrEqual(0.01);
    expect(Number.isFinite(logLikelihood(allCorrect, params))).toBe(true);
  });
});
