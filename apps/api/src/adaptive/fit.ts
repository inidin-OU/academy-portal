import { BKT_DEFAULTS, type BktParams } from "./bkt.js";

/**
 * Plausibility bounds while fitting: without them EM can land on degenerate
 * models (e.g. guess > 0.5, where "mastery" predicts worse than not knowing),
 * a known identifiability problem of BKT (Baker, Corbett & Aleven 2008).
 */
export const BOUNDS: Record<keyof BktParams, [number, number]> = {
  init: [0.01, 0.95],
  learn: [0.01, 0.5],
  slip: [0.01, 0.3],
  guess: [0.01, 0.4],
};

const clamp = (k: keyof BktParams, v: number) => Math.min(BOUNDS[k][1], Math.max(BOUNDS[k][0], v));

/** Log-likelihood of observed answer sequences under a BKT model (forward algorithm). */
export function logLikelihood(sequences: boolean[][], p: BktParams): number {
  let ll = 0;
  for (const seq of sequences) {
    let known = p.init;
    for (const correct of seq) {
      const pCorrect = known * (1 - p.slip) + (1 - known) * p.guess;
      const pObs = correct ? pCorrect : 1 - pCorrect;
      ll += Math.log(Math.max(pObs, 1e-12));
      const post = correct ? (known * (1 - p.slip)) / pCorrect : (known * p.slip) / (1 - pCorrect);
      known = post + (1 - post) * p.learn;
    }
  }
  return ll;
}

/**
 * Fits BKT parameters for one skill by expectation-maximisation (Baum-Welch on
 * the two-state hidden Markov model: unknown -> known, no forgetting), from
 * per-learner answer sequences in time order.
 */
export function fitBkt(
  sequences: boolean[][],
  start: BktParams = BKT_DEFAULTS,
  opts: { maxIterations?: number; tolerance?: number } = {},
): {
  params: BktParams;
  logLikelihood: number;
  iterations: number;
} {
  const seqs = sequences.filter((s) => s.length > 0);
  let p = { ...start };
  let prev = logLikelihood(seqs, p);
  let iterations = 0;
  for (; iterations < (opts.maxIterations ?? 200); iterations++) {
    let initSum = 0;
    let learnNum = 0;
    let learnDen = 0;
    let guessNum = 0;
    let guessDen = 0;
    let slipNum = 0;
    let slipDen = 0;
    for (const seq of seqs) {
      const n = seq.length;
      const emit = (state: 0 | 1, correct: boolean) =>
        state === 1 ? (correct ? 1 - p.slip : p.slip) : correct ? p.guess : 1 - p.guess;
      // Forward (scaled): a[t][k] = P(state_t = k | obs_1..t).
      const a: [number, number][] = [];
      const scale: number[] = [];
      for (let t = 0; t < n; t++) {
        const prior: [number, number] =
          t === 0 ? [1 - p.init, p.init] : [a[t - 1]![0] * (1 - p.learn), a[t - 1]![1] + a[t - 1]![0] * p.learn];
        const f: [number, number] = [prior[0] * emit(0, seq[t]!), prior[1] * emit(1, seq[t]!)];
        const c = f[0] + f[1];
        scale.push(c);
        a.push([f[0] / c, f[1] / c]);
      }
      // Backward with the same scaling.
      // oxlint-disable-next-line unicorn/no-new-array -- n slots, filled from the end
      const b: [number, number][] = new Array(n);
      b[n - 1] = [1, 1];
      for (let t = n - 2; t >= 0; t--) {
        const e0 = emit(0, seq[t + 1]!);
        const e1 = emit(1, seq[t + 1]!);
        const nb = b[t + 1]!;
        b[t] = [((1 - p.learn) * e0 * nb[0] + p.learn * e1 * nb[1]) / scale[t + 1]!, (e1 * nb[1]) / scale[t + 1]!];
      }
      for (let t = 0; t < n; t++) {
        const g0 = a[t]![0] * b[t]![0];
        const g1 = a[t]![1] * b[t]![1];
        const z = g0 + g1;
        const gamma0 = g0 / z;
        const gamma1 = g1 / z;
        if (t === 0) initSum += gamma1;
        if (seq[t]) guessNum += gamma0;
        guessDen += gamma0;
        if (!seq[t]) slipNum += gamma1;
        slipDen += gamma1;
        if (t < n - 1) {
          // Expected unknown -> known transitions between t and t+1.
          const xi = (a[t]![0] * p.learn * emit(1, seq[t + 1]!) * b[t + 1]![1]) / scale[t + 1]!;
          learnNum += xi;
          learnDen += gamma0;
        }
      }
    }
    p = {
      init: clamp("init", initSum / seqs.length),
      learn: clamp("learn", learnDen ? learnNum / learnDen : p.learn),
      guess: clamp("guess", guessDen ? guessNum / guessDen : p.guess),
      slip: clamp("slip", slipDen ? slipNum / slipDen : p.slip),
    };
    const ll = logLikelihood(seqs, p);
    if (Math.abs(ll - prev) < (opts.tolerance ?? 1e-6)) {
      prev = ll;
      iterations++;
      break;
    }
    prev = ll;
  }
  return { params: p, logLikelihood: prev, iterations };
}
