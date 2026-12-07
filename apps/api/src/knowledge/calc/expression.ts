import { isIanaZone } from "../../time/platform-zone.js";
import { daysIn, isZoneText } from "./figures.js";
import { NUMBER_TEXT, readNumber, type Dec } from "./numbers.js";
import { countUnit, knownUnit, MAX_UNIT_WORDS, type Unit } from "./units.js";

/**
 * What the model writes in `{{calc: …}}` (ADR 0542), read into a tree. The words of the language are
 * English (today, now, sum, in, excluding); numbers, units and dates as the material writes them.
 *
 *   expression := ("sum" sum ("," sum)* | sum) ("in" unit)? ("excluding" date ("," date)*)?
 *   sum        := product (("+" | "-") product)*
 *   product    := factor (("×" | "*" | "/" | "÷") factor)*
 *   factor     := "-" factor | "(" sum ")" | number unit? | currency number | date time? zone? | "today" time? zone? | "now"
 */
export type Node =
  | { k: "number"; value: Dec; unit: Unit | null; text: string }
  | { k: "day"; days: string[]; text: string; time: string | null; zone: string | null }
  | { k: "today"; time: string | null; zone: string | null }
  | { k: "now" }
  | { k: "neg"; of: Node }
  | { k: "op"; op: "+" | "-" | "*" | "/"; a: Node; b: Node };

export interface Expression {
  terms: Node[];
  /** The unit to show the result in. */
  into: Unit | null;
  /** A zone to show the result's time in as well ("in America/New_York"). */
  intoZone: string | null;
  /** Holidays the material names, left out of business days. */
  excluding: string[];
}

/** An expression that can't be read: which part. */
export class Unreadable extends Error {
  constructor(
    readonly code: "expression_unreadable" | "number_ambiguous" | "date_ambiguous" | "zone_unknown",
    readonly value?: string,
  ) {
    super(code);
  }
}

type Token =
  | { t: "num"; text: string }
  | { t: "date"; text: string }
  | { t: "time"; text: string }
  | { t: "word"; text: string }
  | { t: "zone"; text: string }
  | { t: "op"; text: string };

const DATE_TOKEN = new RegExp(
  [
    /\d{4}-\d{2}-\d{2}/.source,
    /\d{1,2}\.\d{1,2}\.\d{4}/.source,
    /\d{1,2}\/\d{1,2}\/\d{4}/.source,
    /\d{1,2}\.?\s+(?:de\s+)?\p{L}{3,10}\s+(?:de\s+)?\d{4}/u.source,
    /\p{L}{3,10}\s+\d{1,2},?\s+\d{4}/u.source,
  ]
    .map((s) => `(?:${s})`)
    .join("|"),
  "uy",
);
const TIME_TOKEN = /\d{1,2}:\d{2}(?:\s*(?:Uhr|h)\b)?/uy;
const NUMBER_TOKEN = new RegExp(NUMBER_TEXT.source.replace(/\[-−\]\?/g, ""), "uy");
const ZONE_TOKEN = /[A-Z][A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?/y;
const WORD_TOKEN = /[\p{L}%€$£¥][\p{L}\p{M}³.$]*/uy;
const OP_TOKEN = /[-+−–×*·/÷(),]/y;

function sticky(re: RegExp, text: string, at: number): string | null {
  re.lastIndex = at;
  const m = re.exec(text);
  return m ? m[0] : null;
}

/** The tokens of an expression; a date only where it names a day ("31. März 2026", not "31 März"). */
export function tokens(text: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text.charAt(at))) {
      at++;
      continue;
    }
    const date = sticky(DATE_TOKEN, text, at);
    if (date && daysIn(date)) {
      out.push({ t: "date", text: date });
      at += date.length;
      continue;
    }
    const tries: [Token["t"], RegExp][] = [
      ["time", TIME_TOKEN],
      ["num", NUMBER_TOKEN],
      ["zone", ZONE_TOKEN],
      ["word", WORD_TOKEN],
      ["op", OP_TOKEN],
    ];
    const hit = tries.map(([t, re]) => [t, sticky(re, text, at)] as const).find(([, m]) => m);
    if (!hit) throw new Unreadable("expression_unreadable", text.slice(at, at + 12));
    const found = hit[1] ?? "";
    out.push({ t: hit[0], text: found } as Token);
    at += found.length;
  }
  return out;
}

const OPS: Record<string, "+" | "-" | "*" | "/"> = {
  "+": "+",
  "-": "-",
  "−": "-",
  "–": "-",
  "×": "*",
  "*": "*",
  "·": "*",
  "/": "/",
  "÷": "/",
};
const KEYWORDS = new Set(["today", "now", "sum", "in", "excluding"]);

/** Reads the tokens of an expression, one rule of the grammar per method. */
class Parser {
  private i = 0;

  constructor(
    private readonly ts: Token[],
    private readonly region?: string | null,
  ) {}

  private peek = () => this.ts[this.i];
  private peekText = () => this.ts[this.i]?.text ?? "";
  private take = () => this.ts[this.i++]?.text ?? "";
  private word = (w: string) => this.peek()?.t === "word" && this.peekText().toLowerCase() === w;
  private op = (...o: string[]) => this.peek()?.t === "op" && o.includes(this.peekText());
  private isZone = () => this.peek()?.t === "zone" || (this.peek()?.t === "word" && isZoneText(this.peekText()));
  private fail = (): never => {
    throw new Unreadable("expression_unreadable", this.ts[this.i]?.text);
  };
  get done() {
    return this.i >= this.ts.length;
  }

  /** Unit words after a number: the longest known run, else one unknown word (a count). */
  unit(): Unit | null {
    for (let k = MAX_UNIT_WORDS; k >= 1; k--) {
      const run = this.ts.slice(this.i, this.i + k);
      if (run.length < k || run.some((t) => t.t !== "word" || KEYWORDS.has(t.text.toLowerCase()))) continue;
      const u = knownUnit(run.map((t) => t.text).join(" "));
      if (u) {
        this.i += k;
        return u;
      }
    }
    if (this.peek()?.t === "word" && !KEYWORDS.has(this.peekText().toLowerCase())) return countUnit(this.take());
    return null;
  }

  private timeAndZone(): { time: string | null; zone: string | null } {
    const time = this.peek()?.t === "time" ? this.take().replace(/\s*(?:Uhr|h)$/u, "") : null;
    if (!time || !this.isZone()) return { time, zone: null };
    const zone = this.take();
    if (!isZoneText(zone) && !isIanaZone(zone)) throw new Unreadable("zone_unknown", zone);
    return { time, zone };
  }

  private number(text: string, u: Unit | null): Node {
    const value = readNumber(text, this.region);
    if (value === "ambiguous") throw new Unreadable("number_ambiguous", text);
    if (!value) return this.fail();
    const unit = u ?? this.unit();
    return { k: "number", value, unit, text: u ? `${u.written} ${text}` : unit ? `${text} ${unit.written}` : text };
  }

  private day(text: string): Node {
    const read = daysIn(text);
    if (!read) return this.fail();
    if (read.ambiguous) throw new Unreadable("date_ambiguous", text);
    return { k: "day", days: read.days, text, ...this.timeAndZone() };
  }

  private factor(): Node {
    const t = this.peek();
    if (!t) return this.fail();
    if (this.op("-", "−", "–")) {
      this.i++;
      return { k: "neg", of: this.factor() };
    }
    if (this.op("(")) {
      this.i++;
      const inner = this.sum();
      if (!this.op(")")) this.fail();
      this.i++;
      return inner;
    }
    this.i++;
    if (t.t === "num") return this.number(t.text, null);
    if (t.t === "date") return this.day(t.text);
    const word = t.t === "word" ? t.text.toLowerCase() : "";
    if (word === "today") return { k: "today", ...this.timeAndZone() };
    if (word === "now") return { k: "now" };
    const currency = word ? knownUnit(t.text) : null;
    if (currency?.dim.startsWith("currency:") && this.peek()?.t === "num") return this.number(this.take(), currency);
    return this.fail();
  }

  private product(): Node {
    let a = this.factor();
    while (this.op("×", "*", "·", "/", "÷")) a = { k: "op", op: OPS[this.take()] ?? this.fail(), a, b: this.factor() };
    return a;
  }

  sum(): Node {
    let a = this.product();
    while (this.op("+", "-", "−", "–")) a = { k: "op", op: OPS[this.take()] ?? this.fail(), a, b: this.product() };
    return a;
  }

  /** "sum a, b, c" or one sum. */
  terms(): Node[] {
    if (!this.word("sum")) return [this.sum()];
    this.i++;
    const terms = [this.sum()];
    while (this.op(",")) {
      this.i++;
      terms.push(this.sum());
    }
    return terms;
  }

  /** "in <unit>" or "in <zone>". */
  into(): { into: Unit | null; intoZone: string | null } {
    if (!this.word("in")) return { into: null, intoZone: null };
    this.i++;
    if (!this.isZone()) return { into: this.unit() ?? this.fail(), intoZone: null };
    const intoZone = this.take();
    if (!isZoneText(intoZone)) throw new Unreadable("zone_unknown", intoZone);
    return { into: null, intoZone };
  }

  /** "excluding <date>, <date>". */
  excluding(): string[] {
    const out: string[] = [];
    if (!this.word("excluding")) return out;
    this.i++;
    do {
      if (this.op(",")) this.i++;
      const t = this.ts[this.i++];
      if (!t || t.t !== "date") return this.fail();
      out.push(t.text);
    } while (this.op(","));
    return out;
  }

  end(): void {
    if (!this.done) this.fail();
  }
}

/** Reads an expression; throws Unreadable. `region` reads "1.500" (ADR 0514). */
export function parse(text: string, region?: string | null): Expression {
  const parser = new Parser(tokens(text), region);
  const terms = parser.terms();
  const { into, intoZone } = parser.into();
  const excluding = parser.excluding();
  parser.end();
  return { terms, into, intoZone, excluding };
}
