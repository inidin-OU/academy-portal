import type { Locale } from "@/lib/i18n";

/**
 * Templates for the canvas (ADR 0117): a row of sheets, one per step of a way of working, each with
 * a guiding question and the tiles of the portal that fit the step (notes, text, tables, files,
 * code, Mermaid, diagrams, colours and fonts). Texts are kept here in every language of the portal.
 */
export type Text = Record<Locale, string>;

/** What a sheet holds below its question. */
export type Kind = "notes" | "text" | "table" | "file" | "code" | "mermaid" | "concept" | "design";
export interface Step {
  h: Text;
  q: Text;
  k: Kind;
  cols?: Text[];
  labels?: Text[];
}
/** Who it is for: trainers, mentoring, learners. */
export type Who = "T" | "M" | "S";
export interface Template {
  id: string;
  star: boolean;
  who: Who[];
  name: Text;
  about: Text;
  steps: Step[];
}
