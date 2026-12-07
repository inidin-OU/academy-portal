/**
 * What the server checked in an answer from the knowledge (ADR 0542): the calculations it did and the
 * figures it found no ground for. Kept with the message (`MentorMessage.calculations`, `figuresChecked`).
 */

/** Why the server didn't do a calculation (ADR 0542). */
export const calcGaps = [
  "expression_unreadable",
  "number_ambiguous",
  "date_ambiguous",
  "zone_unknown",
  "value_not_in_source",
  "unit_not_in_source",
  "unit_missing",
  "date_not_in_source",
  "time_not_in_source",
  "zone_not_in_source",
  "units_incompatible",
  "currency_conversion",
  "unit_unsupported",
  "division_by_zero",
  "not_whole",
] as const;
export type CalcGap = (typeof calcGaps)[number];

/** What a calculation's result rests on (ADR 0542). */
export const calcNotes = [
  "rounded",
  "zone_of_organisation",
  "holidays_not_counted",
  "holidays_from_sources",
  "today_of_person",
] as const;
export type CalcNote = (typeof calcNotes)[number];

/** A calculation the server did for an answer from the knowledge (ADR 0542). */
export interface MentorCalculation {
  /** As the model wrote it in `{{calc: …}}`. */
  expression: string;
  /** The result as it stands in the answer; null when it wasn't done. */
  result: string | null;
  /** Why it wasn't done; null when it was. */
  gap: CalcGap | null;
  /** The part of the expression the gap is about ("14", "17:00"). */
  gapValue?: string | null;
  /** The time zone a date or time of the result counts in. */
  zone: string | null;
  notes: CalcNote[];
}

/** A figure of an answer that the server found no ground for (ADR 0542). */
export interface FigureFlag {
  /** As the answer writes it. */
  figure: string;
  /**
   * not_in_sources: neither in the sources, the person's words nor a calculation of the server;
   * unit_added, zone_added: the value is there, but not with this unit or time zone.
   */
  reason: "not_in_sources" | "unit_added" | "zone_added";
}
