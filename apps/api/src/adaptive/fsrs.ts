/**
 * FSRS (Free Spaced Repetition Scheduler, v5) for scheduling skill reviews
 * (HLD §9.3). Memory state per learner and skill: stability S (days until
 * recall probability falls to 90%) and difficulty D (1..10).
 */
export type Rating = 1 | 2 | 3 | 4; // again | hard | good | easy

/** FSRS-5 default parameters. */
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
  2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
] as const;
const w = (i: number) => W[i]!;

const DECAY = -0.5;
const FACTOR = 19 / 81; // makes R(S, S) = 0.9
const DESIRED_RETENTION = 0.9;
const MAX_INTERVAL_DAYS = 365;

export interface MemoryState {
  stability: number;
  difficulty: number;
}

const clampD = (d: number) => Math.min(10, Math.max(1, d));

/** Probability of recall after `elapsedDays` with stability `s`. */
export function retrievability(elapsedDays: number, s: number): number {
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / s, DECAY);
}

const initDifficulty = (g: Rating) => clampD(w(4) - Math.exp(w(5) * (g - 1)) + 1);

/** Memory state after a review; `prev` is undefined for the first review. */
export function review(prev: MemoryState | undefined, g: Rating, elapsedDays: number): MemoryState {
  if (!prev) return { stability: w(g - 1), difficulty: initDifficulty(g) };
  const { stability: s, difficulty: d } = prev;
  const r = retrievability(elapsedDays, s);

  // Difficulty moves with the rating, damped near the top, and reverts towards the "easy" default.
  const delta = -w(6) * (g - 3);
  const damped = d + (delta * (10 - d)) / 9;
  const difficulty = clampD(w(7) * initDifficulty(4) + (1 - w(7)) * damped);

  let stability: number;
  if (g === 1) {
    const lapse = w(11) * Math.pow(d, -w(12)) * (Math.pow(s + 1, w(13)) - 1) * Math.exp(w(14) * (1 - r));
    stability = Math.min(lapse, s);
  } else {
    const hard = g === 2 ? w(15) : 1;
    const easy = g === 4 ? w(16) : 1;
    stability =
      s * (Math.exp(w(8)) * (11 - d) * Math.pow(s, -w(9)) * (Math.exp(w(10) * (1 - r)) - 1) * hard * easy + 1);
  }
  return { stability: Math.max(0.1, stability), difficulty };
}

/** Days until the next review, for the target retention. */
export function intervalDays(s: number): number {
  const days = (s / FACTOR) * (Math.pow(DESIRED_RETENTION, 1 / DECAY) - 1);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(1 / 24, days));
}
