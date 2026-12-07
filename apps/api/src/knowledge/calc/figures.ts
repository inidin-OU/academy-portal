import type { Day } from "../../time/calendar.js";
import { isIanaZone } from "../../time/platform-zone.js";
import { NUMBER_TEXT, plain, readNumber, type Dec } from "./numbers.js";
import { countUnit, isCount, knownUnit, MAX_UNIT_WORDS, type Unit } from "./units.js";

/**
 * The figures a text holds (ADR 0542): numbers with the unit they are written with, calendar days, times of
 * day and time zones. The calculations take their values only from these figures of the passages and of what
 * the person wrote, and the check of an answer compares its figures with them. A table passage (a Markdown
 * table, ADR 0473) gives a number in a column the unit its header names ("Gewicht (kg)").
 */
export interface Figure {
  value: Dec;
  unit: Unit | null;
  /** As the text writes it. */
  text: string;
}

export interface Figures {
  numbers: Figure[];
  days: Set<Day>;
  /** Times of day, "HH:MM". */
  times: Set<string>;
  /** Time zones as written: IANA names and abbreviations. */
  zones: Set<string>;
}

export const emptyFigures = (): Figures => ({ numbers: [], days: new Set(), times: new Set(), zones: new Set() });

/** Month names in the six languages in use, January first. */
const MONTHS: string[][] = [
  ["januar", "jänner", "january", "janvier", "enero", "gennaio", "jaanuar"],
  ["februar", "february", "février", "febrero", "febbraio", "veebruar"],
  ["märz", "march", "mars", "marzo", "märts"],
  ["april", "avril", "abril", "aprile", "aprill"],
  ["mai", "may", "mayo", "maggio"],
  ["juni", "june", "juin", "junio", "giugno", "juuni"],
  ["juli", "july", "juillet", "julio", "luglio", "juuli"],
  ["august", "août", "agosto"],
  ["september", "septembre", "septiembre", "settembre"],
  ["oktober", "october", "octobre", "octubre", "ottobre", "oktoober"],
  ["november", "novembre", "noviembre"],
  ["dezember", "december", "décembre", "diciembre", "dicembre", "detsember"],
];
const monthOf = new Map(MONTHS.flatMap((names, i) => names.map((name) => [name, i + 1] as const)));
const MONTH = [...monthOf.keys()].sort((a, b) => b.length - a.length).join("|");

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
/** A group of a match as a number (NaN where it is missing, which makes no day). */
const num = (m: RegExpExecArray, i: number) => Number(m[i] ?? Number.NaN);
/** A group of a match as a month by its name (0 where it is none, which makes no day). */
const month = (m: RegExpExecArray, i: number) => monthOf.get((m[i] ?? "").toLowerCase()) ?? 0;

/** A calendar day if it exists ("2026-02-30" doesn't). */
export function validDay(y: number, m: number, d: number): Day | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
    ? `${pad(y, 4)}-${pad(m)}-${pad(d)}`
    : null;
}

/** How dates are written: ISO, day.month.year, day/month/year (either way round), and with month names. */
const DATE_FORMS: { re: RegExp; days: (m: RegExpExecArray) => (Day | null)[] }[] = [
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, days: (m) => [validDay(num(m, 1), num(m, 2), num(m, 3))] },
  { re: /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g, days: (m) => [validDay(num(m, 3), num(m, 2), num(m, 1))] },
  {
    re: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
    days: (m) => [validDay(num(m, 3), num(m, 2), num(m, 1)), validDay(num(m, 3), num(m, 1), num(m, 2))],
  },
  {
    re: new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})\\.?\\s+(?:de\\s+)?(${MONTH})\\s+(?:de\\s+)?(\\d{4})\\b`, "giu"),
    days: (m) => [validDay(num(m, 3), month(m, 2), num(m, 1))],
  },
  {
    re: new RegExp(`(?<![\\p{L}])(${MONTH})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, "giu"),
    days: (m) => [validDay(num(m, 3), month(m, 1), num(m, 2))],
  },
];

/** The calendar days a piece of text names: one, or two where day and month can be either way round. */
export function daysIn(text: string): { days: Day[]; ambiguous: boolean } | null {
  for (const form of DATE_FORMS) {
    const re = new RegExp(`^(?:${form.re.source})$`, form.re.flags.replace("g", ""));
    const m = re.exec(text.trim());
    if (!m) continue;
    const days = [...new Set(form.days(m).filter((d): d is Day => d !== null))];
    return days.length ? { days, ambiguous: days.length > 1 } : null;
  }
  return null;
}

/** The dates a text writes, each with its text and the days it can mean. */
export function datesIn(text: string): { text: string; days: Day[] }[] {
  const out: { text: string; days: Day[] }[] = [];
  for (const form of DATE_FORMS)
    for (const m of text.matchAll(new RegExp(form.re.source, form.re.flags))) {
      const days = form.days(m as RegExpExecArray).filter((d): d is Day => d !== null);
      if (days.length) out.push({ text: m[0], days });
    }
  return out;
}

/** "am"/"pm", also "a.m.", "p. m." (English, Spanish). */
const MERIDIEM = String.raw`(a\.?\s?m\.?|p\.?\s?m\.?)(?![\p{L}])`;
/** Words that put a time of day after them: um (de), ore, alle (it), kell (et), a las (es), à (fr). */
const AT = String.raw`(?<=(?<![\p{L}])(?:um|ore|alle|kell|a las|à)\s)`;

/**
 * Times of day as the six languages write them, each with its hour, minutes and "am"/"pm":
 * "17:00" (also with "Uhr", "h", "pm"), "17.30 Uhr", "5.30 pm", "17h30" and "17 h 30" (fr), "9 Uhr",
 * "5 pm", and "um 17.30", "ore 17.30", "kell 17.30", "a las 17.30", "à 17.30". A dot between two numbers
 * makes a time only so: "12.50 EUR" stays an amount.
 */
const TIME_FORMS: RegExp[] = [
  new RegExp(String.raw`(?<![\d:.,])(\d{1,2}):(\d{2})(?![\d:]|[.,]\d)(?:\s*(?:uhr\b|h\b|${MERIDIEM}))?`, "giu"),
  new RegExp(String.raw`(?<![\d:.,])(\d{1,2})\.(\d{2})\s*(?:uhr\b|h\b|${MERIDIEM})`, "giu"),
  // Not a duration ("2 h 30 min").
  new RegExp(String.raw`(?<![\d:.,])(\d{1,2})\s?h\s?(\d{2})(?!\d|[.,]\d|\s*min)()`, "giu"),
  // Not an amount ("um 12.50 EUR").
  new RegExp(String.raw`${AT}(\d{1,2})[.](\d{2})(?!\d|[.,]\d|\s*(?:[€$£¥]|EUR|USD|GBP|CHF))()`, "giu"),
  new RegExp(String.raw`(?<![\d:.,])(\d{1,2})()\s*(?:uhr\b|${MERIDIEM})`, "giu"),
];

/** A time of day from its parts, "HH:MM"; null when it names none (13 pm, 25:00, 17:75). */
function timeOf(hour: string | undefined, minute: string | undefined, meridiem: string | undefined): string | null {
  let h = Number(hour);
  const m = Number(minute || 0);
  if (!Number.isInteger(h) || m > 59) return null;
  const half = meridiem?.toLowerCase().replace(/[^ap]/g, "");
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === "p" ? 12 : 0);
  }
  return h <= 24 ? `${pad(h)}:${pad(m)}` : null;
}

/** Text with its times of day blanked out, each one noted in `times`. */
function blankTimes(text: string, times: Set<string>): string {
  let out = text;
  for (const form of TIME_FORMS)
    out = out.replace(form, (all: string, h?: string, min?: string, half?: string) => {
      const time = timeOf(h, min, half);
      if (!time) return all;
      times.add(time);
      return " ".repeat(all.length);
    });
  return out;
}

const ZONE_ABBREVIATIONS = new Set(
  "UTC GMT CET CEST MEZ MESZ EET EEST OEZ OESZ WET WEST WEZ WESZ BST IST EST EDT CST CDT MST MDT PST PDT JST".split(
    " ",
  ),
);
const ZONE = /\b(?:[A-Z][A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?|[A-Z]{3,4})\b/g;

/** A time zone as written: an IANA name ("Europe/Paris") or a known abbreviation ("UTC", "MEZ"). */
export const isZoneText = (t: string) => ZONE_ABBREVIATIONS.has(t) || (t.includes("/") && isIanaZone(t));

/** Unit words right after a number ("14 Tage", "3 business days"), the longest known one first. */
function unitAfter(text: string, from: number): { unit: Unit; end: number } | null {
  const rest = text.slice(from);
  const words = /^[  ]*([\p{L}%€$£¥][\p{L}\p{M}³.$]*(?:[  ]+[\p{L}][\p{L}\p{M}.]*){0,2})/u.exec(rest);
  if (!words) return null;
  const lead = rest.length - rest.trimStart().length;
  const parts = (words[1] ?? "").split(/[  ]+/);
  for (let k = Math.min(MAX_UNIT_WORDS, parts.length); k >= 1; k--) {
    const joined = parts.slice(0, k).join(" ");
    // A sentence's full stop isn't part of the unit; an abbreviation's is ("Std.").
    for (const written of [joined.replace(/[.,;:]$/, ""), joined]) {
      const unit = knownUnit(written);
      if (unit) return { unit: { ...unit, written }, end: from + lead + written.length };
    }
  }
  const word = (parts[0] ?? "").replace(/[.,;:]+$/, "");
  return /^\p{L}{2,}$/u.test(word) ? { unit: countUnit(word), end: from + lead + word.length } : null;
}

/** A currency written before a number ("€ 12,50", "EUR 12,50"). */
function currencyBefore(text: string, at: number): Unit | null {
  const m = /([\p{L}€$£¥]{1,4})[  ]?$/u.exec(text.slice(Math.max(0, at - 6), at));
  const unit = m ? knownUnit(m[1] ?? "") : null;
  return unit?.dim.startsWith("currency:") ? unit : null;
}

/**
 * The unit a table header names: "Gewicht (kg)", "Betrag [EUR]", "Preis in €", "Anteil %", also in a
 * header joined over rows ("Laufzeit (h) › gesamt", ADR 0542).
 */
export function headerUnit(header: string): Unit | null {
  for (const m of header.matchAll(/[([]\s*([^()[\]]{1,20}?)\s*[)\]]/g)) {
    const unit = knownUnit(m[1] ?? "");
    if (unit) return unit;
  }
  const m = /(?:^|\s)(?:in|en)\s+(\S{1,12})\s*$/iu.exec(header) ?? /(%|€|\$|£)\s*$/.exec(header);
  return m ? knownUnit(m[1] ?? "") : null;
}

const NUMBER_IN_TEXT = new RegExp(`(?<![\\p{L}\\d.,/:-])(?:${NUMBER_TEXT.source})(?![\\d])`, "gu");

/** Numbers of a line with their unit; `fallback`: the unit a table column's header names. */
function numbersOf(line: string, region: string | null | undefined, fallback: Unit | null): Figure[] {
  const out: Figure[] = [];
  for (const m of line.matchAll(NUMBER_IN_TEXT)) {
    const text = m[0];
    const at = m.index;
    if (/^[\p{L}]/u.test(line.slice(at + text.length, at + text.length + 1))) continue; // part of a code ("4471B")
    const read = readNumber(text, region);
    if (!read) continue;
    const after = unitAfter(line, at + text.length);
    const unit =
      currencyBefore(line, at) ??
      (after && !isCount(after.unit) ? after.unit : null) ??
      fallback ??
      after?.unit ??
      null;
    const values = read === "ambiguous" ? bothReadings(text) : [read];
    for (const value of values) out.push({ value, unit, text: text.trim() });
  }
  return out;
}

/** "1.500" read both ways: 1500 and 1.5. */
function bothReadings(text: string): Dec[] {
  return [readNumber(text, "DE"), readNumber(text, "GB")].filter((v): v is Dec => typeof v === "object" && v !== null);
}

/** Text with dates and times blanked out, so their digits aren't read as numbers. */
function blankDatesAndTimes(text: string, into: Figures): string {
  let out = text;
  for (const form of DATE_FORMS)
    out = out.replace(new RegExp(form.re.source, form.re.flags), (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      for (const d of form.days(m)) if (d) into.days.add(d);
      return " ".repeat(String(args[0]).length);
    });
  return blankTimes(out, into.times);
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

/** The time zones a text names. */
export const zonesIn = (text: string): string[] => (text.match(ZONE) ?? []).filter(isZoneText);

/** The times of day a text writes ("17:00", "9 Uhr", "5.30 pm"), each with its text. */
export function timesIn(text: string): { text: string; time: string }[] {
  const out: { text: string; time: string }[] = [];
  let rest = text;
  for (const form of TIME_FORMS)
    rest = rest.replace(form, (all: string, h?: string, min?: string, half?: string) => {
      const time = timeOf(h, min, half);
      if (!time) return all;
      out.push({ text: all.trim(), time });
      return " ".repeat(all.length);
    });
  return out;
}

/** The figures of texts: passages, the person's words, or an answer. */
export function figuresOf(texts: readonly string[], region?: string | null): Figures {
  const out = emptyFigures();
  for (const text of texts) {
    for (const z of zonesIn(text)) out.zones.add(z);
    let header: (Unit | null)[] | null = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = blankDatesAndTimes(raw, out);
      const isRow = /^\s*\|.*\|\s*$/.test(raw);
      if (!isRow) {
        header = null;
        out.numbers.push(...numbersOf(line, region, null));
        continue;
      }
      if (/^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(raw)) continue;
      if (!header) {
        header = cells(raw).map(headerUnit);
        continue;
      }
      const units = header;
      cells(line).forEach((cell, i) => out.numbers.push(...numbersOf(cell, region, units[i] ?? null)));
    }
  }
  return out;
}

/** Two sets of figures as one. */
export function joinFigures(...all: Figures[]): Figures {
  const out = emptyFigures();
  for (const f of all) {
    out.numbers.push(...f.numbers);
    for (const d of f.days) out.days.add(d);
    for (const t of f.times) out.times.add(t);
    for (const z of f.zones) out.zones.add(z);
  }
  return out;
}

/** The occurrences of a value in figures (compared as values: "12,50" is "12.5"). */
export const occurrences = (figures: Figures, value: Dec): Figure[] => {
  const key = plain(value)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
  return figures.numbers.filter(
    (f) =>
      plain(f.value)
        .replace(/(\.\d*?)0+$/, "$1")
        .replace(/\.$/, "") === key,
  );
};
