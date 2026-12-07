import {
  addDays,
  addDaysLocal,
  addMonths,
  addMonthsLocal,
  instantOf,
  localDay,
  localWeekday,
  type Day,
} from "../../time/calendar.js";
import type { CalcGap, CalcNote } from "@academy/contracts";
import { parse, Unreadable, type Node } from "./expression.js";
import { daysIn, occurrences, type Figures } from "./figures.js";
import * as D from "./numbers.js";
import { isCalendarStep, isCount, isCurrency, type Unit } from "./units.js";

/**
 * The server's calculations (ADR 0542): an expression the model wrote, worked out with exact decimals,
 * units within a dimension and calendar days in a named zone (`src/time/`). Every value comes from the
 * material or from the person; a unit, a time zone or a calendar the material doesn't give is never added:
 * the calculation stops and names what is missing.
 */

export type { CalcGap, CalcNote };

export class Gap extends Error {
  constructor(
    readonly code: CalcGap,
    readonly value?: string,
  ) {
    super(code);
  }
}

export interface CalcContext {
  /** The instant "now" and "today" mean (clock.now() of the turn). */
  now: Date;
  /** The person's zone: Person → organisation → platform (ADR 0535). */
  personZone: string;
  /** The organisation's zone: a time of its documents without a zone counts in it (owner, 02.12.2026). */
  organisationZone: string;
  /** The figures of the passages and of what the person wrote. */
  figures: Figures;
  /** The organisation's region, for reading "1.500" (ADR 0514). */
  region?: string | null;
}

export type Value =
  | { k: "q"; v: D.Dec; unit: Unit | null; places: number; exact: boolean; span?: [Day, Day] }
  | { k: "day"; day: Day }
  | { k: "at"; at: Date; zone: string };

export interface Worked {
  value: Value;
  notes: CalcNote[];
  /** A zone to show a time in as well. */
  intoZone: string | null;
}

/** Whole numbers up to twelve without a unit are counts anyone may use ("× 2", "÷ 12"). */
const FREE_COUNT = D.dec(12);

/** A number of the expression: it must stand in the material or the person's words, with the same unit. */
function sourced(node: Extract<Node, { k: "number" }>, ctx: CalcContext): void {
  const found = occurrences(ctx.figures, node.value);
  if (
    !node.unit &&
    D.isWhole(node.value) &&
    D.compare(node.value, D.dec(0)) >= 0 &&
    D.compare(node.value, FREE_COUNT) <= 0
  )
    return;
  if (!found.length) throw new Gap("value_not_in_source", node.text);
  const unit = node.unit;
  if (unit && !found.some((f) => f.unit?.id === unit.id)) throw new Gap("unit_not_in_source", node.text);
}

function dayOf(node: Extract<Node, { k: "day" }>, ctx: CalcContext): Day {
  const day = node.days.find((d) => ctx.figures.days.has(d));
  if (!day) throw new Gap("date_not_in_source", node.text);
  return day;
}

/** A wall-clock time on a day: in the zone the material names, else the organisation's, said in a note. */
function timeOn(day: Day, time: string, zone: string | null, ctx: CalcContext, notes: Set<CalcNote>): Value {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const key = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  if (!ctx.figures.times.has(key)) throw new Gap("time_not_in_source", time);
  if (zone && !ctx.figures.zones.has(zone)) throw new Gap("zone_not_in_source", zone);
  const z = zone ? zoneNamed(zone) : ctx.organisationZone;
  if (!zone) notes.add("zone_of_organisation");
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  return { k: "at", at: instantOf(z, { year: y, month: mo, day: d, hour: h, minute: m }), zone: z };
}

/** Abbreviations with one meaning in Europe, as zones of the time zone database; others stay unknown. */
const ABBREVIATED: Record<string, string> = {
  UTC: "UTC",
  GMT: "UTC",
  CET: "CET",
  CEST: "CET",
  MEZ: "CET",
  MESZ: "CET",
  EET: "EET",
  EEST: "EET",
  OEZ: "EET",
  OESZ: "EET",
  WET: "WET",
  WEST: "WET",
  WEZ: "WET",
  WESZ: "WET",
};

/** The zone a text names: an IANA name, or an abbreviation with one meaning; else the gap. */
export function zoneNamed(text: string): string {
  if (text.includes("/")) return text;
  const z = ABBREVIATED[text];
  if (!z) throw new Gap("zone_unknown", text);
  return z;
}

const q = (v: D.Dec, unit: Unit | null, places = v.scale, exact = true): Value => ({ k: "q", v, unit, places, exact });

/** `v` in `unit` as a value in `to` (same dimension). */
function convert(v: D.Dec, from: Unit, to: Unit): { v: D.Dec; exact: boolean } {
  if (from.id === to.id) return { v, exact: true };
  const { value, exact } = D.div(D.mul(v, from.factor), to.factor);
  return { v: value, exact };
}

function checkSameDim(a: Unit, b: Unit): void {
  if (a.dim === b.dim) return;
  throw new Gap(isCurrency(a) && isCurrency(b) ? "currency_conversion" : "units_incompatible");
}

const textOf = (node: Node): string | undefined => (node.k === "number" ? node.text : undefined);

function addQuantities(
  a: Extract<Value, { k: "q" }>,
  b: Extract<Value, { k: "q" }>,
  sign: 1 | -1,
  nodes: [Node, Node],
): Value {
  const bv = sign === 1 ? b.v : D.neg(b.v);
  const places = Math.max(a.places, b.places);
  if (!a.unit || !b.unit) {
    const measured = a.unit && !isCount(a.unit) ? a : b.unit && !isCount(b.unit) ? b : null;
    if (measured) throw new Gap("unit_missing", textOf(measured === a ? nodes[1] : nodes[0]));
    return q(D.add(a.v, bv), a.unit ?? b.unit, places, a.exact && b.exact);
  }
  checkSameDim(a.unit, b.unit);
  const to = D.compare(a.unit.factor, b.unit.factor) <= 0 ? a.unit : b.unit;
  const x = convert(a.v, a.unit, to);
  const y = convert(bv, b.unit, to);
  return q(D.add(x.v, y.v), to, places, a.exact && b.exact && x.exact && y.exact);
}

/** `n` business days (Monday to Friday) after `day`, leaving out the holidays given. */
function businessDays(day: Day, n: number, holidays: Set<Day>): Day {
  const step = n < 0 ? -1 : 1;
  let at = day;
  for (let left = Math.abs(n); left > 0;) {
    at = addDays(at, step);
    const wd = localWeekday("UTC", new Date(`${at}T12:00:00Z`));
    if (wd <= 5 && !holidays.has(at)) left--;
  }
  return at;
}

/** Business days after `from` up to and including `to`. */
function businessDaysBetween(from: Day, to: Day, holidays: Set<Day>): number {
  const [a, b, sign] = from <= to ? [from, to, 1] : [to, from, -1];
  let count = 0;
  for (let at = addDays(a, 1); at <= b; at = addDays(at, 1)) {
    const wd = localWeekday("UTC", new Date(`${at}T12:00:00Z`));
    if (wd <= 5 && !holidays.has(at)) count++;
  }
  return count * sign;
}

interface Run {
  ctx: CalcContext;
  notes: Set<CalcNote>;
  holidays: Set<Day>;
}

function whole(v: D.Dec, text?: string): number {
  if (!D.isWhole(v)) throw new Gap("not_whole", text);
  return D.toNumber(v);
}

/** A calendar day or a time moved by a duration. */
function move(
  base: Exclude<Value, { k: "q" }>,
  by: Extract<Value, { k: "q" }>,
  sign: 1 | -1,
  run: Run,
  text?: string,
): Value {
  if (!by.unit) throw new Gap("unit_missing", text);
  const u = by.unit;
  if (base.k === "day") {
    if (!isCalendarStep(u)) throw new Gap("units_incompatible");
    const n = whole(D.mul(by.v, u.dim === "months" ? u.factor : D.dec(1)), text) * sign;
    if (u.dim === "business_day") {
      run.notes.add(run.holidays.size ? "holidays_from_sources" : "holidays_not_counted");
      return { k: "day", day: businessDays(base.day, n, run.holidays) };
    }
    if (u.dim === "months") return { k: "day", day: addMonths(base.day, n) };
    return { k: "day", day: addDays(base.day, n * (u.id === "week" ? 7 : 1)) };
  }
  if (u.dim === "months")
    return { ...base, at: addMonthsLocal(base.zone, base.at, whole(D.mul(by.v, u.factor), text) * sign) };
  if (u.id === "d" || u.id === "week")
    return { ...base, at: addDaysLocal(base.zone, base.at, whole(by.v, text) * sign * (u.id === "week" ? 7 : 1)) };
  if (u.dim !== "time") throw new Gap("units_incompatible");
  const ms = D.toNumber(D.mul(by.v, u.factor)) * 1000 * sign;
  return { ...base, at: new Date(base.at.getTime() + ms) };
}

function addValues(a: Value, b: Value, sign: 1 | -1, nodes: [Node, Node], run: Run): Value {
  if (a.k === "q" && b.k === "q") return addQuantities(a, b, sign, nodes);
  if (a.k !== "q" && b.k === "q") return move(a, b, sign, run, textOf(nodes[1]));
  if (a.k === "q" && b.k !== "q" && sign === 1) return move(b, a, 1, run, textOf(nodes[0]));
  if (a.k === "day" && b.k === "day" && sign === -1) {
    const days = Math.round((Date.parse(`${a.day}T00:00:00Z`) - Date.parse(`${b.day}T00:00:00Z`)) / 86_400_000);
    return {
      k: "q",
      v: D.dec(days),
      unit: { id: "d", dim: "time", factor: D.dec(86_400), intl: "day", written: "d" },
      places: 0,
      exact: true,
      span: [b.day, a.day],
    };
  }
  if (a.k === "at" && b.k === "at" && sign === -1) {
    const minutes = Math.round((a.at.getTime() - b.at.getTime()) / 60_000);
    return q(D.dec(minutes), { id: "min", dim: "time", factor: D.dec(60), intl: "minute", written: "min" });
  }
  throw new Gap("unit_unsupported");
}

type Q = Extract<Value, { k: "q" }>;

/** a / b: the same dimension gives a ratio, a measure divided by a plain number or a count keeps its unit. */
function divideValues(a: Q, b: Q): Value {
  if (D.isZero(b.v)) throw new Gap("division_by_zero");
  const exact = a.exact && b.exact;
  const places = Math.max(a.places, b.places, 2);
  const ua = a.unit;
  const ub = b.unit && !isCount(b.unit) ? b.unit : null;
  if (ua && ub) {
    checkSameDim(ua, ub);
    const x = convert(a.v, ua, ub);
    const r = D.div(x.v, b.v);
    return q(r.value, null, places, exact && x.exact && r.exact);
  }
  if (ub) throw new Gap("unit_unsupported");
  const r = D.div(a.v, b.v);
  return q(r.value, ua, places, exact && r.exact);
}

/** a × b: a percentage is a share of the other; a measure times a plain number or a count keeps its unit. */
function multiplyValues(a: Q, b: Q): Value {
  const exact = a.exact && b.exact;
  const places = Math.max(a.places, b.places);
  const pa = a.unit?.dim === "percent";
  const pb = b.unit?.dim === "percent";
  if (pa && pb) throw new Gap("unit_unsupported");
  if (pa || pb) {
    const [p, other] = pa ? [a, b] : [b, a];
    return q(D.mul(D.mul(p.v, p.unit?.factor ?? D.dec(1, 2)), other.v), other.unit, places, exact);
  }
  const measured = [a.unit, b.unit].filter((u) => u && !isCount(u));
  if (measured.length > 1) throw new Gap("unit_unsupported");
  return q(D.mul(a.v, b.v), measured[0] ?? a.unit ?? b.unit ?? null, places, exact);
}

function mulValues(a: Value, b: Value, divide: boolean): Value {
  if (a.k !== "q" || b.k !== "q") throw new Gap("unit_unsupported");
  return divide ? divideValues(a, b) : multiplyValues(a, b);
}

function evaluateNode(node: Node, run: Run): Value {
  const { ctx } = run;
  switch (node.k) {
    case "number":
      sourced(node, ctx);
      return q(node.value, node.unit);
    case "day": {
      const day = dayOf(node, ctx);
      return node.time ? timeOn(day, node.time, node.zone, ctx, run.notes) : { k: "day", day };
    }
    case "today": {
      run.notes.add("today_of_person");
      const day = localDay(ctx.personZone, ctx.now);
      return node.time ? timeOn(day, node.time, node.zone, ctx, run.notes) : { k: "day", day };
    }
    case "now":
      run.notes.add("today_of_person");
      return { k: "at", at: ctx.now, zone: ctx.personZone };
    case "neg": {
      const v = evaluateNode(node.of, run);
      if (v.k !== "q") throw new Gap("unit_unsupported");
      return { ...v, v: D.neg(v.v) };
    }
    case "op": {
      const a = evaluateNode(node.a, run);
      const b = evaluateNode(node.b, run);
      if (node.op === "+" || node.op === "-") return addValues(a, b, node.op === "+" ? 1 : -1, [node.a, node.b], run);
      return mulValues(a, b, node.op === "/");
    }
  }
}

/** The result shown in another unit, or a span of days counted in business days. */
function into(value: Value, unit: Unit, run: Run): Value {
  if (value.k !== "q" || !value.unit) throw new Gap("unit_unsupported");
  if (unit.dim === "business_day" && value.span) {
    run.notes.add(run.holidays.size ? "holidays_from_sources" : "holidays_not_counted");
    return q(D.dec(businessDaysBetween(value.span[0], value.span[1], run.holidays)), unit);
  }
  checkSameDim(value.unit, unit);
  const c = convert(value.v, value.unit, unit);
  return q(c.v, unit, value.places, value.exact && c.exact);
}

/** Works an expression out, or throws a Gap that names what is missing. */
export function work(expression: string, ctx: CalcContext): Worked {
  let parsed;
  try {
    parsed = parse(expression, ctx.region);
  } catch (err) {
    if (err instanceof Unreadable) throw new Gap(err.code, err.value);
    throw err;
  }
  const holidays = new Set<Day>();
  for (const text of parsed.excluding) {
    const read = daysIn(text);
    const day = read?.days.find((d) => ctx.figures.days.has(d));
    if (!day) throw new Gap("date_not_in_source", text);
    holidays.add(day);
  }
  const run: Run = { ctx, notes: new Set(), holidays };
  const [first, ...rest] = parsed.terms;
  if (!first) throw new Gap("expression_unreadable");
  let value = evaluateNode(first, run);
  let before = first;
  for (const term of rest) {
    value = addValues(value, evaluateNode(term, run), 1, [before, term], run);
    before = term;
  }
  if (parsed.into) value = into(value, parsed.into, run);
  if (value.k === "q" && !value.exact) run.notes.add("rounded");
  return { value, notes: [...run.notes], intoZone: parsed.intoZone };
}
