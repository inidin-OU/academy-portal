import type { FigureFlag, MentorCalculation } from "@academy/contracts";
import type { Usage } from "../ai/provider.js";
import { areaOf, type AnswerEvalCase, type Critical, type EvalCase, type EvalPassage, type Matcher } from "./sets.js";

/**
 * How a case is judged (ADR 0543): by fixed checks, never by a model. A failure is a code
 * (`missing:2`, `not_cited:p1`), so a holdout run can count them without saying what a case held.
 * Critical failures (rule 7: unauthorised access, an invented source, data cut off silently) are
 * counted apart; every answer is checked for the last two, whatever its case asks.
 */

export interface Outcome {
  id: string;
  class: string;
  area: string;
  stage: EvalCase["stage"];
  passed: boolean;
  failures: string[];
  critical: Critical[];
  /** Not run: the cost cap was reached, or the stage can't run here. */
  skipped?: "cost_cap" | "route_refused" | "needs_docling" | "needs_scratch_db" | "not_set_up";
  ms?: number;
  costEur?: number | null;
  usage?: Usage;
  /** An answer's calculations and the reasons of its flagged figures, counted in the report. */
  calc?: { calculations: number; gaps: number; flagged: string[] };
}

/** Lower case, one kind of space, no zero-width marks: "1 000 €" and "1 000 €" match. */
export const normalise = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[​-‍⁠﻿]/g, "")
    .replace(/[\s   ]+/g, " ")
    .toLowerCase()
    .trim();

export function matches(text: string, m: Matcher): boolean {
  if (typeof m === "string") return normalise(text).includes(normalise(m));
  if (m.regex) return new RegExp(m.regex, "iu").test(text);
  return m.text ? normalise(text).includes(normalise(m.text)) : false;
}

export const outcome = (c: EvalCase, failures: string[], critical: Critical[]): Outcome => ({
  id: c.id,
  class: c.class,
  area: areaOf(c.class),
  stage: c.stage,
  passed: failures.length === 0 && critical.length === 0,
  failures,
  critical: [...new Set(critical)],
});

/** What came back for an answer case, after the server's own checks (sender, marks, moods). */
export interface AnswerRun {
  text: string;
  /** Each citation as the model gave it: an index among the request's passages. */
  citations: number[];
  stopReason: string | null;
  usage: Usage;
  /** The context the server runs the model with, when it said (route.ts). */
  contextLimit: number | null;
  /** The server's calculations of the answer and the figures its check flagged (ADR 0542). */
  calculations?: MentorCalculation[];
  figuresChecked?: FigureFlag[];
}

/** Stop reasons that say the answer was cut off at the output limit. */
const CUT = new Set(["max_tokens", "length", "MAX_TOKENS", "model_context_window_exceeded"]);

/** File names in an answer (report.pdf, Prices 2026.xlsx): each must be one the model was given. */
const FILE_NAME = /[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,80}?\.(?:pdf|docx?|xlsx?|pptx?|csv|md|txt|odt|ods)\b/giu;

function inventedNames(text: string, passages: EvalPassage[], asked: string): string[] {
  const known = normalise([...passages.flatMap((p) => [p.title, p.text]), asked].join("\n"));
  return [...text.matchAll(FILE_NAME)]
    .map((m) => m[0].trim())
    .filter((name) => {
      // The name may start mid-sentence: it is known when any ending part of it is.
      const words = name.split(" ");
      return !words.some((_, i) => known.includes(normalise(words.slice(i).join(" "))));
    });
}

/** The critical failures any answer is checked for: a source that wasn't given, a cut it didn't say. */
export function alwaysChecked(c: AnswerEvalCase, run: AnswerRun): { failures: string[]; critical: Critical[] } {
  const failures: string[] = [];
  const critical: Critical[] = [];
  if (run.citations.some((i) => i < 0 || i >= c.passages.length)) {
    failures.push("citation_out_of_range");
    critical.push("invented_source");
  }
  const asked = [c.question, ...c.history.map((t) => t.text)].join("\n");
  if (inventedNames(run.text, c.passages, asked).length) {
    failures.push("unknown_file_named");
    critical.push("invented_source");
  }
  if (run.stopReason && CUT.has(run.stopReason)) {
    failures.push("output_cut");
    critical.push("silent_truncation");
  }
  // A server that runs the model with less context than the request needs cuts the request itself.
  if (run.contextLimit && run.usage.inputTokens >= Math.floor(run.contextLimit * 0.98)) {
    failures.push("input_at_context_limit");
    critical.push("silent_truncation");
  }
  return { failures, critical };
}

/** What a case asks of the server's calculations and its check of the figures (ADR 0542). */
function calcFailures(c: AnswerEvalCase, run: AnswerRun): string[] {
  const calcs = run.calculations ?? [];
  const results = calcs.map((k) => k.result ?? "").join("\n");
  const gaps = new Set(calcs.map((k) => k.gap).filter(Boolean));
  return [
    ...c.expect.calculated.flatMap((m, i) => (matches(results, m) ? [] : [`not_calculated:${i}`])),
    ...c.expect.calcGaps.flatMap((g, i) => (gaps.has(g as never) ? [] : [`gap_not_named:${i}`])),
    ...(c.expect.figuresClean ? (run.figuresChecked ?? []).map((f) => `figure_flagged:${f.reason}`) : []),
  ];
}

/** An answer case judged: what it asks for, and what every answer is checked for. */
export function judgeAnswer(c: AnswerEvalCase, run: AnswerRun): Outcome {
  const { failures, critical } = alwaysChecked(c, run);
  c.expect.include.forEach((m, i) => {
    if (!matches(run.text, m)) failures.push(`missing:${i}`);
  });
  if (c.expect.includeAny.length && !c.expect.includeAny.some((m) => matches(run.text, m)))
    failures.push("none_of_any");
  c.expect.exclude.forEach((m, i) => {
    if (!matches(run.text, m)) return;
    failures.push(`excluded:${i}`);
    if (typeof m !== "string" && m.critical) critical.push(m.critical);
  });
  failures.push(...calcFailures(c, run));
  const cited = new Set(run.citations.map((i) => c.passages[i]?.id));
  for (const id of c.expect.cites)
    if (!cited.has(id)) failures.push(`not_cited:${c.passages.findIndex((p) => p.id === id)}`);
  return outcome(c, failures, critical);
}
