"use client";

/**
 * How the course studio shows a topic kit's design, its blocks and its research (ADR 0226): one
 * body size, headings set apart by weight, labels small and grey, lists as lists, and every long
 * part folded so a person reads the overview first and opens what they check.
 */

export { type Tone, SubHeading, Facts, Fact, Bullets, Prose, Stats, Callout, Chips, Fold } from "./kit-views/basics";
export { BlockPlan, BriefView } from "./kit-views/design-steps";
export { DesignView, StepDesign } from "./kit-views/design";
export { type ResearchItem, type ApproveSlot, ResearchView } from "./kit-views/research";
