import type { FigureFlag, MentorCalculation } from "@academy/contracts";
import { localDay } from "../time/calendar.js";
import {
  datesIn,
  figuresOf,
  joinFigures,
  occurrences,
  timesIn,
  zonesIn,
  type Figure,
  type Figures,
} from "./calc/figures.js";
import * as D from "./calc/numbers.js";
import { isCount } from "./calc/units.js";

/**
 * The check of an answer's figures (ADR 0542; quality strategy rule 4, FACT-01 to FACT-03): a number, a
 * date, a time or a time zone of the answer that stands neither in the sources, in what the person wrote,
 * in the turn's date and zones nor in a calculation of the server is listed; so is a number of the sources
 * that the answer gives a unit or a time zone the sources don't. The answer stays as it is (the owner,
 * 02.12.2026): the person sees a note naming those figures. It catches a model that calculates itself
 * instead of writing `{{calc: …}}`, whatever route answered.
 */

/** At most this many figures are named. */
const MAX_FLAGS = 10;
/** Whole numbers up to twelve without a unit are counts and list numbers, not figures. */
const SMALL = D.dec(12);

export interface FigureContext {
  /** The figures of the passages and of the person's words. */
  figures: Figures;
  calculations: MentorCalculation[];
  now: Date;
  zones: string[];
  region?: string | null;
}

/** What the answer may state without a source: the turn's date and time, its zones, the results. */
function allowed(ctx: FigureContext): Figures {
  const results = figuresOf(
    ctx.calculations.map((c) => c.result ?? ""),
    ctx.region,
  );
  const all = joinFigures(ctx.figures, results);
  for (const zone of [...ctx.zones, ...ctx.calculations.map((c) => c.zone)]) if (zone) all.zones.add(zone);
  for (const zone of ctx.zones) all.days.add(localDay(zone, ctx.now));
  all.numbers.push({
    value: D.dec(Number(localDay(ctx.zones[0] ?? "UTC", ctx.now).slice(0, 4))),
    unit: null,
    text: "",
  });
  return all;
}

const blankCitations = (text: string) => text.replace(/\[\s*\d{1,3}(?:\s*,\s*\d{1,3})*\s*\]/g, " ");

/** The figures of an answer without ground; `masked`: the answer with the server's results blanked out. */
export function checkFigures(masked: string, ctx: FigureContext): FigureFlag[] {
  const text = blankCitations(masked);
  const ok = allowed(ctx);
  const flags: FigureFlag[] = [];
  const flag = (figure: string, reason: FigureFlag["reason"]) => {
    if (!flags.some((f) => f.figure === figure)) flags.push({ figure, reason });
  };
  for (const d of datesIn(text)) if (!d.days.some((day) => ok.days.has(day))) flag(d.text, "not_in_sources");
  for (const t of timesIn(text)) if (!ok.times.has(t.time)) flag(t.text, "not_in_sources");
  for (const z of zonesIn(text)) if (!ok.zones.has(z)) flag(z, "zone_added");
  for (const [figure, reason] of numberVerdicts(text, ok, ctx.region)) if (reason) flag(figure, reason);
  return flags.slice(0, MAX_FLAGS);
}

/** A small whole number without a unit: a count or a list's number, not a figure. */
const isCount0to12 = (f: Figure) =>
  D.isWhole(f.value) && D.compare(f.value, D.dec(0)) >= 0 && D.compare(f.value, SMALL) <= 0;

/**
 * The numbers of an answer, each with why it has no ground or null. A number written ambiguously
 * ("1.500") is read both ways: it has ground when either reading has.
 */
function numberVerdicts(text: string, ok: Figures, region?: string | null): Map<string, FigureFlag["reason"] | null> {
  const verdicts = new Map<string, FigureFlag["reason"] | null>();
  for (const f of figuresOf([text], region).numbers) {
    const measured = f.unit && !isCount(f.unit) ? f.unit : null;
    if (!measured && isCount0to12(f)) continue;
    const found = occurrences(ok, f.value);
    const shown = measured ? `${f.text} ${measured.written}` : f.text;
    const unitMissing = measured && !found.some((o) => o.unit?.id === measured.id);
    const reason = !found.length ? "not_in_sources" : unitMissing ? "unit_added" : null;
    if (verdicts.get(shown) !== null) verdicts.set(shown, reason);
  }
  return verdicts;
}
