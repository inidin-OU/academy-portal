import type { MentorCalculation } from "@academy/contracts";
import { localDay, localWeekday } from "../../time/calendar.js";
import { Gap, work, type CalcContext } from "./evaluate.js";
import { gapText, resultText } from "./render.js";

/**
 * The calculations of one answer from the knowledge (ADR 0542). The model doesn't calculate: it writes
 * `{{calc: …}}` where a result belongs, as it writes [n] for a citation, so every model of the chain can
 * (ADR 0516; a model without tool calling too). The server works each one out and puts the result, or what
 * is missing, in its place, while the answer streams and in what is stored. The same expression gives the
 * same result within a turn: it is worked out once.
 */

/** `{{calc: …}}` as the model writes it. */
export const CALC = /\{\{\s*calc\s*:\s*([^{}]{1,400}?)\s*\}\}/gi;
/** Where an unfinished `{{` stops being held back: no expression is this long. */
const HOLD_MAX = 420;

export class TurnCalc {
  private readonly done = new Map<string, MentorCalculation>();
  private order: string[] = [];
  private held = "";

  constructor(
    private readonly ctx: CalcContext,
    private readonly language: string,
  ) {}

  /** What the model is told with the turn: the person's date and time, and the zones. */
  block(): string {
    const { now, personZone, organisationZone } = this.ctx;
    const day = localDay(personZone, now);
    const time = new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: personZone }).format(now);
    const weekday = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][
      localWeekday(personZone, now) - 1
    ];
    const zones =
      personZone === organisationZone
        ? `${personZone}, the person's and the organisation's time zone`
        : `${personZone}, the person's time zone; the organisation's time zone is ${organisationZone}`;
    return `<calculations>\nNow: ${weekday} ${day}, ${time} in ${zones}. Write calculations as {{calc: …}}; the system works them out.\n</calculations>`;
  }

  /** One expression worked out (once per turn) and recorded. */
  private calc(expression: string): MentorCalculation {
    const key = expression.trim();
    const known = this.done.get(key);
    if (known) {
      if (!this.order.includes(key)) this.order.push(key);
      return known;
    }
    const { personZone, organisationZone } = this.ctx;
    let out: MentorCalculation;
    try {
      const worked = work(key, this.ctx);
      const zone =
        worked.value.k === "at" ? worked.value.zone : worked.notes.includes("today_of_person") ? personZone : null;
      out = {
        expression: key,
        result: resultText(worked, this.language, personZone, organisationZone),
        gap: null,
        zone,
        notes: worked.notes,
      };
    } catch (err) {
      if (!(err instanceof Gap)) throw err;
      out = { expression: key, result: null, gap: err.code, gapValue: err.value ?? null, zone: null, notes: [] };
    }
    this.done.set(key, out);
    this.order.push(key);
    return out;
  }

  /** The text that stands in place of a calculation. */
  private shown(c: MentorCalculation): string {
    return c.result ?? gapText(c.gap ?? "expression_unreadable", c.gapValue ?? undefined, this.language);
  }

  /** Text with every calculation replaced by its result, and the same text with the results blanked out. */
  apply(text: string): { text: string; masked: string } {
    let masked = "";
    let last = 0;
    const out = text.replace(CALC, (all: string, expression: string, at: number) => {
      masked += text.slice(last, at) + " ";
      last = at + all.length;
      return this.shown(this.calc(expression));
    });
    masked += text.slice(last);
    return { text: out, masked };
  }

  /** A piece of streamed text: what can be shown now; an unfinished `{{calc` waits for its end. */
  push(delta: string): string {
    const text = this.held + delta;
    const open = text.lastIndexOf("{{");
    const start = open >= 0 && !text.includes("}}", open) ? open : text.endsWith("{") ? text.length - 1 : -1;
    if (start >= 0 && text.length - start <= HOLD_MAX) {
      this.held = text.slice(start);
      return this.apply(text.slice(0, start)).text;
    }
    this.held = "";
    return this.apply(text).text;
  }

  /** The end of the stream: what was held back, an unfinished calculation as one that can't be read. */
  end(last = ""): string {
    const text = this.push(last) + this.held;
    this.held = "";
    return text.replace(/\{\{\s*calc\s*:[^}]*$/i, () => gapText("expression_unreadable", undefined, this.language));
  }

  /** The calculations of the answer, in order. */
  records(): MentorCalculation[] {
    return this.order.flatMap((k) => this.done.get(k) ?? []);
  }

  /** Forget what the stream recorded; the stored answer records its own in order (`apply`). */
  restart(): void {
    this.order = [];
  }
}
