import type { MentorCalculation } from "@academy/contracts";
import type { CalcContext } from "./evaluate.js";
import { TurnCalc } from "./turn.js";

/**
 * The server's calculations as pure functions (ADR 0542), for callers outside the companion's route, such as
 * the evaluation harness (P10): what the model is told before it answers, the answer with its `{{calc: …}}`
 * worked out, and the check of the answer's figures. The route itself goes through
 * `modules/mentor/answer-calc.ts`, which does the same with the turn's zones and material.
 */

export type { CalcContext, CalcGap, CalcNote } from "./evaluate.js";
export { work, Gap } from "./evaluate.js";
export { figuresOf, joinFigures, type Figures } from "./figures.js";
export { checkFigures, type FigureContext } from "../figure-check.js";

/** Before the model: the `<calculations>` block with the person's date, time and zones. */
export const calculationsBlock = (ctx: CalcContext): string => new TurnCalc(ctx, "en").block();

/**
 * After the model: its text with every `{{calc: …}}` replaced by the result or by what is missing (in
 * `language`), the same text with those results blanked out (for `checkFigures`), and the calculations.
 */
export function applyCalculations(
  text: string,
  ctx: CalcContext,
  language: string,
): { text: string; masked: string; calculations: MentorCalculation[] } {
  const turn = new TurnCalc(ctx, language);
  const applied = turn.apply(text);
  return { ...applied, calculations: turn.records() };
}
