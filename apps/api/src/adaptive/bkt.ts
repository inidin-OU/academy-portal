/**
 * Bayesian Knowledge Tracing (HLD §9.3): the probability that a learner has
 * mastered a skill, updated from each correct or incorrect answer.
 */
export interface BktParams {
  /** Prior probability of mastery before any evidence. */
  init: number;
  /** Chance of learning the skill at each practice opportunity. */
  learn: number;
  /** Chance a learner who has mastered the skill still answers wrongly. */
  slip: number;
  /** Chance a learner who hasn't mastered it answers correctly anyway. */
  guess: number;
}

export const BKT_DEFAULTS: BktParams = { init: 0.25, learn: 0.15, slip: 0.1, guess: 0.25 };

/** Mastery at or above this is treated as "known": its content becomes optional. */
export const MASTERED = 0.95;

export function bktUpdate(pMastery: number, correct: boolean, p: BktParams = BKT_DEFAULTS): number {
  const posterior = correct
    ? (pMastery * (1 - p.slip)) / (pMastery * (1 - p.slip) + (1 - pMastery) * p.guess)
    : (pMastery * p.slip) / (pMastery * p.slip + (1 - pMastery) * (1 - p.guess));
  const next = posterior + (1 - posterior) * p.learn;
  return Math.min(0.999, Math.max(0.001, next));
}
