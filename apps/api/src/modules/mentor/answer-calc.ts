import type { DraftSender, FigureFlag, MentorCalculation } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Sql } from "../../db/client.js";
import { currentRegion } from "../../ai/region-scope.js";
import { figuresOf, joinFigures } from "../../knowledge/calc/figures.js";
import { TurnCalc } from "../../knowledge/calc/turn.js";
import { answerSender, type DraftRecord, type SenderCheckedRecord } from "../../knowledge/draft.js";
import { checkFigures } from "../../knowledge/figure-check.js";
import { searchResultTexts, type SenderContext } from "../../knowledge/sender-check.js";
import { now } from "../../time/clock.js";
import { zoneOfPerson, zoneOfTenant } from "../../time/zones.js";

/**
 * Calculations in answers from the knowledge (ADR 0542), the companion's side: the turn's date and zones,
 * the results put in while the answer streams, and the check of the answer's figures before it is stored.
 * Only answers from the knowledge (the owner, 02.12.2026): the course mentor helps people practise and
 * doesn't calculate for them. Kept apart from the companion's long routes file.
 */

/** What an answer from the knowledge keeps of its calculations and its figures' check. */
export interface AnswerChecks {
  calculations: MentorCalculation[];
  figuresChecked: FigureFlag[];
}

/** An answer whose sender needed no record, kept for its calculations or figures. */
export interface ChecksRecord {
  type: "checked";
  checks: AnswerChecks;
}

export type AnswerRecord = (DraftRecord | SenderCheckedRecord) & { checks?: AnswerChecks };

/** A turn's calculations; for any answer not from the knowledge, one that passes text through. */
export interface AnswerCalc {
  /** The <calculations> block for the turn; "" off the knowledge. */
  block: string;
  /** Streamed text, with results put in. */
  push(text: string): string;
  /** The end of the stream. */
  end(text: string): string;
  turn: TurnCalc | null;
  zones: string[];
  now: Date;
  who: SenderContext;
}

const PASS: Omit<AnswerCalc, "who" | "now"> = {
  block: "",
  push: (t) => t,
  end: (t) => t,
  turn: null,
  zones: [],
};

/** The person's and the organisation's zones (ADR 0535): Person → organisation → platform. */
async function zonesOf(sql: Sql, user: Claims, tenantId: string): Promise<[string, string]> {
  const organisation = await zoneOfTenant(sql, tenantId);
  const person = user.acc ? await zoneOfPerson(sql, user.acc, tenantId) : organisation;
  return [person, organisation];
}

/** What a turn's calculations go by: the passages, the replayed history and the person's words. */
interface TurnInput {
  user: Claims;
  tenantId: string;
  knowledge: boolean;
  sources: { text: string }[];
  replay: { history: { content: unknown }[] };
  history: { role: string; text: string }[];
  body: { text: string };
  speaks: { language: string };
}

/**
 * The calculations of a turn, from the material the sender check goes by (ADR 0540): this turn's and the
 * history's passages and what the person wrote.
 */
export async function calcFor(sql: Sql, turn: TurnInput): Promise<AnswerCalc> {
  const who = senderContext(turn.sources, turn.replay.history, turn.history, turn.body.text, turn.speaks.language);
  const at = now();
  if (!turn.knowledge) return { ...PASS, who, now: at };
  const [personZone, organisationZone] = await zonesOf(sql, turn.user, turn.tenantId);
  const region = currentRegion() ?? null;
  const figures = joinFigures(figuresOf(who.material, region), figuresOf(who.ownWords, region));
  const calc = new TurnCalc({ now: at, personZone, organisationZone, figures, region }, turn.speaks.language);
  return {
    block: calc.block(),
    push: (t) => calc.push(t),
    end: (t) => calc.end(t),
    turn: calc,
    zones: [personZone, organisationZone],
    now: at,
    who,
  };
}

/**
 * What the sender check of an answer from the knowledge goes by (ADR 0540), and the calculations too: the
 * passages the model read, this turn's and the replayed history's, and what the person wrote themself.
 */
export const senderContext = (
  sources: { text: string }[],
  replayed: { content: unknown }[],
  history: { role: string; text: string }[],
  asked: string,
  language: string,
): SenderContext => ({
  material: [...sources.map((s) => s.text), ...searchResultTexts(replayed)],
  ownWords: [...history.filter((m) => m.role === "user").map((m) => m.text), asked],
  language,
});

/** Content blocks (as the model's turn is replayed later) with the results put in. */
function applyBlocks(content: unknown[], turn: TurnCalc): unknown[] {
  return content.map((block) => {
    const b = block as { type?: string; text?: string };
    return b.type === "text" && typeof b.text === "string" ? { ...b, text: turn.apply(b.text).text } : block;
  });
}

/**
 * An answer seen to by the server: its calculations put in (ADR 0542), its sender (ADR 0540), then its
 * figures checked. The record keeps the draft or the sender's note and, with either or alone, the checks.
 */
export function answerChecked(
  answer: { text: string; content: unknown[] },
  calc: AnswerCalc,
  draft: { sender: DraftSender; accountName: string | null } | null,
  knowledge = true,
): { text: string; content: unknown[]; record: AnswerRecord | ChecksRecord | null } {
  const turn = calc.turn;
  if (!turn) return answerSender(answer, calc.who, draft, knowledge);
  const applied = turn.apply(answer.text);
  const seen = answerSender(
    { text: applied.text, content: applyBlocks(answer.content, turn) },
    calc.who,
    draft,
    knowledge,
  );
  const calculations = turn.records();
  const figuresChecked = checkFigures(applied.masked, {
    figures: joinFigures(figuresOf(calc.who.material), figuresOf(calc.who.ownWords)),
    calculations,
    now: calc.now,
    zones: calc.zones,
    region: currentRegion() ?? null,
  });
  if (!calculations.length && !figuresChecked.length) return seen;
  const checks = { calculations, figuresChecked };
  return { ...seen, record: seen.record ? { ...seen.record, checks } : { type: "checked", checks } };
}

/** What a message shows of its checks. */
export const checksOf = (record: { checks?: AnswerChecks } | null) =>
  record?.checks
    ? {
        ...(record.checks.calculations.length ? { calculations: record.checks.calculations } : {}),
        ...(record.checks.figuresChecked.length ? { figuresChecked: record.checks.figuresChecked } : {}),
      }
    : {};
