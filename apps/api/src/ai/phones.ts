import { isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

/**
 * Phone numbers in text (ADR 0506, ADR 0507): one deterministic detector for the gateway's masking
 * of what leaves the platform and for the documents' removal of people. No model is asked.
 *
 * It finds; it never decides whether a source is masked. It returns ranges of the original text:
 * - a contact label ("Tel", "TEL-", "Fax:", "Phone", "Mobil", "T:", "F-0…") makes the number after it
 *   a phone number when it has 6 to 15 digits; so does a phone or fax field (a table column);
 * - without a label a number needs 8 to 15 digits and the look of one: "+" with a possible length
 *   for its country (libphonenumber), a leading 0 ("0151 …", "(030) …", "0049 …"), at least three
 *   groups split by spaces ("612 345 678"), or, only when a region is given, a valid number of that
 *   region ("2025550123" in "US"). Without a region nothing of a country is assumed;
 * - a token of letters and digits ("AB-CD-20261128-01", "INC_2026_000123", "B.2026.0042") is never
 *   searched inside, except its last part when that starts like a number ("REF-0151…", "NR-0151 2345
 *   6789"): then the number is masked and the rest of the token stays. A date keeps its text;
 * - an extension ("ext. 89", "Durchwahl 12", "-89") belongs to its number.
 */

export type PhoneReason = "label" | "field" | "international" | "national" | "grouped";

export interface PhoneSpan {
  start: number;
  end: number;
  reason: PhoneReason;
}

export interface PhoneOptions {
  /**
   * The region (ISO 3166 alpha-2) the text comes from, when it is known, e.g. from the organisation's
   * profile. Without one, numbers are judged by their shape alone.
   */
  region?: string;
  /** The whole text is the value of a phone or fax field, e.g. a cell of a "Telefon" column. */
  field?: "phone";
}

/** Space within a line: never a line break or a tab, which part cells and lines. */
const S = String.raw`[ \u00a0\u202f]`;
const LEFT = String.raw`(?<![\p{L}\p{N}_])`;
/** The start of a number: "+49", "(030)", "0151". */
const NUMBER_NEXT = String.raw`(?=\+?\(?\d)`;

/** "Tel", "Tel.-Nr.:", "Telefon", "FAX-", "Phone no.", "Mobil", "Handy": any case, as a word. */
const LONG_LABEL = new RegExp(
  LEFT +
    String.raw`(?:telephone|telefonnummer|telefax|telefon|phone|mobile|mobil|handy|cell|fax|tel)\.?` +
    String.raw`(?:${S}?-?${S}?(?:nr|nummer|no|number)\.?)?` +
    String.raw`(?:${S}{0,3}[:=\-–—]${S}{0,3}|${S}{1,3})` +
    NUMBER_NEXT,
  "giu",
);
/**
 * "T:" and "F:", or "T-0…" and "F-+…": a capital alone is a label only with a separator, and after a
 * hyphen only before a number's start, so "R2026-0201" and "T-2026-0201" are no labels.
 */
const SHORT_LABEL = new RegExp(
  LEFT + String.raw`[TF]\.?(?:${S}{0,3}[:=]${S}{0,3}|${S}{0,3}[-–—]${S}{0,3}(?=\+|0|\(0))` + NUMBER_NEXT,
  "gu",
);

/** Column headers and field names of phone numbers: "Telefon", "Fax-Nr.", "Mobile phone", "Tel. privat". */
const PHONE_FIELD =
  /^(?:.*\b)?(?:tel|telefon(?:nummer|nr)?|telefax|fax|phone|telephone|mobil|mobile|mobilnummer|handy|cell(?:phone)?)(?:\b.*)?$/i;

/** An IBAN, which both callers mask before phone numbers, so that its digits never pass for one. */
export const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;

/** A token of parts joined by "-", "_", "/" or "." ("AB-12", "INC_2026_000123"); a code when it has letters and digits. */
const TOKEN = /(?<![\p{L}\p{N}_])[\p{L}\p{N}]+(?:[-_/.][\p{L}\p{N}]+)+/gu;
/** A token's last parts when they start like a number: "-0151", "_+49…" is never written, "/030". */
const TOKEN_NUMBER = /[-_/.](0\d{2,}(?:[-_/.]\d+)*)$/u;

/** A calendar date with a four-digit year, maybe with a time: "16.11.2026", "2026-11-16 08:20", "11/20/2026". */
const DAY = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const MONTH = String.raw`(?:0?[1-9]|1[0-2])`;
const YEAR = String.raw`(?:19|20)\d\d`;
const DATE = new RegExp(
  String.raw`(?<![\p{N}.])(?:${DAY}([./-])${MONTH}\1${YEAR}|${MONTH}/${DAY}/${YEAR}|${YEAR}([./-])${MONTH}\2${DAY})` +
    String.raw`(?:[ T](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?(?!\p{N})`,
  "gu",
);

/** A part of a number: a digit, or a group in brackets ("(030)", "(0)", "(+49)"). */
const UNIT = String.raw`(?:\(\+?\d{1,5}\)|\d)`;
/** Between two parts: one punctuation mark with a space around it, or one space (one way only: no backtracking). */
const JOIN = String.raw`(?:${S}?[-./–]${S}?|${S})?`;
/** What may be a number: no longer than 41 parts, so a long run of digits costs little. */
const CANDIDATE = new RegExp(String.raw`(?<![\p{L}\p{N}_+])\+?${UNIT}(?:${JOIN}${UNIT}){3,40}(?!\p{N})`, "gu");
/** The same, starting exactly at a given place (the number part of a token). */
const CANDIDATE_AT = new RegExp(String.raw`\+?${UNIT}(?:${JOIN}${UNIT}){3,40}(?!\p{N})`, "uy");
/** An extension written after a number. */
const EXTENSION = new RegExp(
  String.raw`${S}*,?${S}*(?:ext\.?|x|durchwahl|dw\.?|apparat|app\.)${S}*:?${S}*\d{1,6}(?!\p{N})`,
  "iuy",
);

/** "12.345.678", "1,234,567": an amount, not a number to call. */
const THOUSANDS = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})+$/;
/** Groups of digits split by spaces only: "612 345 678". */
const SPACED = /^\d+(?:[ \u00a0\u202f]\d+){2,}$/;

const MAX_DIGITS = 15;
const MIN_DIGITS = 8;
const MIN_LABELLED = 6;
/** Digits after which a new group starting with 0 ("0151") begins the next number: "030 1234 5678 0151 …". */
const WHOLE = 10;
/** Words a run may have for the library to be asked: no number is written in more groups. */
const MAX_WORDS = 7;

const digitsOf = (s: string) => s.replace(/\D/g, "").length;

type Word = { start: number; end: number; text: string };
type Run = { end: number; reason: PhoneReason; next: number };
type Context = {
  text: string;
  starts: Set<number>;
  field: number | null;
  region: CountryCode | undefined;
  /** What the library said about a run, per call: the same text is asked once. */
  asked: Map<string, PhoneReason | null>;
};

/** Where a contact label ends and its number starts. */
function labelledStarts(text: string): Set<number> {
  const starts = new Set<number>();
  for (const re of [LONG_LABEL, SHORT_LABEL]) for (const m of text.matchAll(re)) starts.add(m.index + m[0].length);
  return starts;
}

/** The library's view of a run: "+…" a possible number of its country; else a valid number of the region. */
function byLibrary(run: string, ctx: Context): PhoneReason | null {
  const key = run;
  if (ctx.asked.has(key)) return ctx.asked.get(key)!;
  // "+44 (0)20 …": the trunk 0 in brackets is no digit of the international number.
  const plain = run.replace(/^(\+\d{1,3})[ \u00a0\u202f]?\(0\)/, "$1 ");
  let reason: PhoneReason | null = null;
  if (plain.startsWith("+")) reason = parsePhoneNumberFromString(plain)?.isPossible() ? "international" : null;
  else if (ctx.region) {
    const n = parsePhoneNumberFromString(plain, ctx.region);
    // Valid, and written as it is dialled there: "47112026" is a valid German number only with its 0.
    const asDialled = (s: string) => s.replace(/\D/g, "");
    const own = n?.country === ctx.region;
    if (n?.isValid() && (!own || asDialled(n.formatNational()) === asDialled(plain)))
      reason = own ? "national" : "international";
  }
  ctx.asked.set(key, reason);
  return reason;
}

/** Why a run of words is a phone number, or null when it is none. */
function reasonFor(run: string, words: number, labelled: PhoneReason | null, ctx: Context): PhoneReason | null {
  const digits = digitsOf(run);
  if (digits > MAX_DIGITS) return null;
  if (labelled) return digits >= MIN_LABELLED ? labelled : null;
  if (digits < MIN_DIGITS || THOUSANDS.test(run)) return null;
  if (run.startsWith("+")) return words <= MAX_WORDS ? byLibrary(run, ctx) : null;
  if (ctx.region && words <= MAX_WORDS) {
    const reason = byLibrary(run, ctx);
    if (reason) return reason;
  }
  // No country assumed: a leading 0 (trunk or international prefix) or spaced groups look like a number.
  if (/^\(?0/.test(run) && !/^0[.,]/.test(run)) return "national";
  const groups = run.split(/\D+/).filter(Boolean).length;
  return SPACED.test(run) && digits / groups >= 2 ? "grouped" : null;
}

/** Dates, and tokens of letters and digits: what no number starts in or runs through. */
function keptRanges(text: string, numberStarts: Set<number>): { kept: [number, number][]; tails: number[] } {
  const kept: [number, number][] = [];
  const tails: number[] = [];
  for (const m of text.matchAll(DATE)) kept.push([m.index, m.index + m[0].length]);
  for (const m of text.matchAll(TOKEN)) {
    const end = m.index + m[0].length;
    if (!/\p{L}/u.test(m[0]) || !/\d/.test(m[0])) continue;
    // "TEL-0301234567" is a label and its number, not a code.
    let labelled = false;
    for (let at = m.index + 1; at < end && !labelled; at++) labelled = numberStarts.has(at);
    if (labelled) continue;
    kept.push([m.index, end]);
    const tail = TOKEN_NUMBER.exec(m[0]);
    if (tail) tails.push(end - tail[1]!.length);
  }
  return { kept, tails };
}

/** The text with dates and tokens as marks of the same length that no number pattern takes, so offsets stay. */
function withoutKept(text: string, kept: [number, number][]): string {
  const parts: string[] = [];
  let at = 0;
  for (const [a, b] of [...kept].sort((x, y) => x[0] - y[0])) {
    if (b <= at) continue;
    const from = Math.max(a, at);
    parts.push(text.slice(at, from), "|".repeat(b - from));
    at = b;
  }
  return parts.join("") + text.slice(at);
}

const wordsOf = (candidate: string, offset: number): Word[] =>
  [...candidate.matchAll(/[^ \u00a0\u202f]+/g)].map((w) => ({
    start: offset + w.index,
    end: offset + w.index + w[0].length,
    text: w[0],
  }));

/**
 * The longest run of words from word `i` that is one phone number. Two numbers may stand side by
 * side ("0301234567 0307654321"): a new "+…" group, or a "0…" group after ten digits, starts the next.
 */
function longestRun(words: Word[], i: number, ctx: Context, labelled: PhoneReason | null): Run | null {
  const first = words[i]!;
  let best: Run | null = null;
  let digits = 0;
  for (let j = i; j < words.length; j++) {
    const w = words[j]!;
    if (j > i && (w.text.startsWith("+") || (/^0\d{2}/.test(w.text) && digits >= WHOLE))) break;
    digits += digitsOf(w.text);
    if (digits > MAX_DIGITS) break;
    if (digits < (labelled ? MIN_LABELLED : MIN_DIGITS)) continue;
    const reason = reasonFor(ctx.text.slice(first.start, w.end), j - i + 1, labelled, ctx);
    if (reason) best = { end: w.end, reason, next: j + 1 };
  }
  return best;
}

const labelOf = (start: number, ctx: Context): PhoneReason | null =>
  !ctx.starts.has(start) ? null : start === ctx.field ? "field" : "label";

/** The phone numbers among candidate words, with an extension after the last. */
function numbersIn(words: Word[], ctx: Context, spans: PhoneSpan[]): void {
  let i = 0;
  while (i < words.length) {
    const best = longestRun(words, i, ctx, labelOf(words[i]!.start, ctx));
    if (!best) {
      i++;
      continue;
    }
    EXTENSION.lastIndex = best.end;
    const ext = best.next === words.length ? EXTENSION.exec(ctx.text) : null;
    spans.push({ start: words[i]!.start, end: ext ? best.end + ext[0].length : best.end, reason: best.reason });
    i = best.next;
  }
}

/**
 * A number at the end of a token ("REF-01512345678", "NR-0151 2345 6789"): masked from where it
 * starts, unless what follows the token is a number of its own ("R2026-0160 0151 2345 6789"), so the
 * token keeps its digits.
 */
function tailNumber(at: number, ctx: Context, spans: PhoneSpan[]): PhoneSpan | null {
  CANDIDATE_AT.lastIndex = at;
  const m = CANDIDATE_AT.exec(ctx.text);
  if (!m) return null;
  const words = wordsOf(m[0], at);
  if (words.length > 1 && spans.some((s) => s.start === words[1]!.start)) return null;
  const best = longestRun(words, 0, ctx, null);
  if (!best || spans.some((s) => s.start < best.end && s.end > at)) return null;
  return { start: at, end: best.end, reason: best.reason };
}

/** The phone numbers in a text, as ranges of it, in order. */
export function phoneSpans(text: string, opts: PhoneOptions = {}): PhoneSpan[] {
  const starts = labelledStarts(text);
  const field = opts.field === "phone" ? text.length - text.trimStart().length : null;
  if (field !== null) starts.add(field);
  const region =
    opts.region && isSupportedCountry(opts.region.toUpperCase())
      ? (opts.region.toUpperCase() as CountryCode)
      : undefined;
  const ctx: Context = { text, starts, field, region, asked: new Map() };
  const { kept, tails } = keptRanges(text, starts);
  const spans: PhoneSpan[] = [];
  for (const m of withoutKept(text, kept).matchAll(CANDIDATE)) numbersIn(wordsOf(m[0], m.index), ctx, spans);
  const found = tails.flatMap((at) => tailNumber(at, ctx, spans) ?? []);
  return found.length ? [...spans, ...found].sort((a, b) => a.start - b.start) : spans;
}

/** The text with each phone number replaced; everything between the ranges stays as written. */
export function replacePhones(text: string, by = "[phone]", opts: PhoneOptions = {}): { text: string; count: number } {
  const spans = phoneSpans(text, opts);
  if (!spans.length) return { text, count: 0 };
  const parts: string[] = [];
  let at = 0;
  for (const s of spans) {
    parts.push(text.slice(at, s.start), by);
    at = s.end;
  }
  parts.push(text.slice(at));
  return { text: parts.join(""), count: spans.length };
}

/** Whether a whole value (a table cell, a field) is one phone number. */
export function isPhoneValue(value: string, opts: PhoneOptions = {}): boolean {
  const t = value.trim();
  if (!t) return false;
  const spans = phoneSpans(t, opts);
  return spans.length === 1 && spans[0]!.start === 0 && spans[0]!.end === t.length;
}

/** Whether a column header or field name is about phone or fax numbers ("Telefon", "Fax-Nr.", "Mobile phone"). */
export const isPhoneField = (name: string) => PHONE_FIELD.test(name.replace(/[*_`]/g, "").trim());
