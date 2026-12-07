import { languageName, type FigureFlag, type MentorCalculation } from "@academy/contracts";
import { assistantBlock, splitMood } from "../ai/mood.js";
import { KNOWLEDGE_MENTOR_SYSTEM } from "../ai/prompts.js";
import {
  searchResultBlocks,
  type ContentBlockParam,
  type LlmProvider,
  type MessageParam,
  type ServedBy,
  type TutorResult,
} from "../ai/provider.js";
import { figuresOf, joinFigures } from "../knowledge/calc/index.js";
import { TurnCalc } from "../knowledge/calc/turn.js";
import { DRAFT_BLOCK } from "../knowledge/draft.js";
import { conflictsBlock } from "../knowledge/validity.js";
import { answerChecked, senderContext, type AnswerCalc } from "../modules/mentor/answer-calc.js";
import { personaAbout, type MascotRow } from "../mascot/mascot.js";
import { stripMarks } from "../modules/voice/sentences.js";
import type { AnswerRun } from "./checks.js";
import type { AnswerEvalCase } from "./sets.js";

/**
 * The answer stage (ADR 0543): a question to the knowledge with given passages, put to the model as
 * the mentor route puts it for the knowledge scope (modules/mentor/message-turn.ts): the knowledge
 * assistant's prompt, the passages as search results, the turn's blocks (the mascot's name and
 * description as the organisation's members see them, ADR 0368; language; known contradictions; a
 * draft's form; the calculations' date and zones, ADR 0542), and after it the server's own steps:
 * calculations put in, the sender, the figures checked (`answerChecked`). What the route adds for
 * courses, planning, voice or minors doesn't apply to knowledge answers and isn't here.
 * test/knowledge-eval.test.ts holds this request against the route's own, so the two can't drift.
 */

/** The turn's language block, word for word as the route writes it (`languageBlock` there). */
export const languageBlock = (own: string) => {
  const name = languageName(own.slice(0, 2));
  return `<language>The learner uses the portal in ${name}. Answer in ${name}, also when their message reaches you in another language (speech recognition can do that), unless they ask you to use another language.</language>`;
};

/** The passages as the model gets them: one source each, `eval:<id>` standing for the passage's address. */
export const caseSources = (c: Pick<AnswerEvalCase, "passages">) =>
  c.passages.map((p) => ({ title: p.title, uri: `eval:${p.id}`, text: p.text }));

/** The mascot a run's answers carry, as `mascotPersona` gives it; null: none (or `--no-mascot`). */
export interface EvalMascot {
  name: string;
  manifest: MascotRow["manifest"] | null;
}

/** The mascot's block of a turn in the case's language, as the route writes it; "" without one. */
export const mascotBlock = (mascot: EvalMascot | null, language: string) =>
  assistantBlock(mascot ? { name: mascot.name, about: personaAbout(mascot.manifest, language) } : null);

/** When and where a case is asked: the run's instant and the organisation's zone, unless the case names its own. */
export interface CalcDefaults {
  now: Date;
  zone: string;
}

/**
 * A case's calculations as `calcFor` makes a turn's (ADR 0542): its passages' and the person's figures,
 * the instant and the zones; the case's own `calc` goes above the run's.
 */
export function caseCalc(c: AnswerEvalCase, defaults: CalcDefaults): AnswerCalc {
  const who = senderContext(caseSources(c), [], c.history, c.question, c.language);
  const region = c.calc?.region ?? null;
  const now = c.calc?.now ? new Date(c.calc.now) : defaults.now;
  const organisationZone = c.calc?.organisationZone ?? defaults.zone;
  const personZone = c.calc?.personZone ?? organisationZone;
  const figures = joinFigures(figuresOf(who.material, region), figuresOf(who.ownWords, region));
  const turn = new TurnCalc({ now, personZone, organisationZone, figures, region }, c.language);
  return {
    block: turn.block(),
    push: (t) => turn.push(t),
    end: (t) => turn.end(t),
    turn,
    zones: [personZone, organisationZone],
    now,
    who,
  };
}

/** The request of an answer case: the system prompt, the earlier turns and this turn's blocks. */
export function answerRequest(
  c: AnswerEvalCase,
  mascot: EvalMascot | null = null,
  calcBlock = "",
): {
  system: string;
  history: MessageParam[];
  turn: ContentBlockParam[];
} {
  const about = [
    mascotBlock(mascot, c.language),
    languageBlock(c.language),
    conflictsBlock({ ended: new Set(), maybeEnded: new Map(), conflicts: c.conflicts }),
    // The draft's form and the calculations' block, joined as the route joins them.
    (c.sender ? DRAFT_BLOCK : "") + calcBlock,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    system: KNOWLEDGE_MENTOR_SYSTEM,
    history: c.history.map((t) => ({ role: t.role, content: t.text })),
    turn: [...searchResultBlocks(caseSources(c)), { type: "text" as const, text: `${about}\n${c.question}` }],
  };
}

export interface AnswerCall extends AnswerRun {
  servedBy?: ServedBy;
  run?: TutorResult["run"];
  model: string;
}

/** What the server's checks kept of an answer (ADR 0542): its calculations and the figures it flagged. */
function checksOfRecord(record: unknown): { calculations: MentorCalculation[]; figuresChecked: FigureFlag[] } {
  const checks = (record as { checks?: { calculations: MentorCalculation[]; figuresChecked: FigureFlag[] } } | null)
    ?.checks;
  return { calculations: checks?.calculations ?? [], figuresChecked: checks?.figuresChecked ?? [] };
}

/** Asks the model an answer case and applies what the server does to an answer before anyone sees it. */
export async function askAnswer(
  provider: LlmProvider,
  c: AnswerEvalCase,
  opts: { timeoutMs: number; contextLimit: number | null; mascot: EvalMascot | null; calc: CalcDefaults },
): Promise<AnswerCall> {
  const citations: number[] = [];
  const calc = caseCalc(c, opts.calc);
  const req = answerRequest(c, opts.mascot, calc.block);
  const result = await provider.streamTutor(
    { ...req, signal: AbortSignal.timeout(opts.timeoutMs) },
    () => {},
    (cite) => citations.push(cite.searchResultIndex),
  );
  const text = splitMood(stripMarks(result.text)).text;
  const draft = c.sender ? { sender: c.sender, accountName: null } : null;
  const seen = answerChecked({ text, content: result.content }, calc, draft, true);
  return {
    text: seen.text,
    citations,
    stopReason: result.stopReason,
    usage: result.usage,
    contextLimit: opts.contextLimit,
    ...checksOfRecord(seen.record),
    servedBy: result.servedBy,
    run: result.servedBy?.run ?? result.run,
    model: result.model,
  };
}
