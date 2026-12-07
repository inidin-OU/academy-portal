import { z } from "zod";
import { Locale } from "./languages";

/**
 * The canvas assistant (ADR 0120): a request in plain words becomes a plan of the canvas's own
 * parts, which the canvas then places like a template. Flat objects keep the plan easy to produce
 * as structured output for every model vendor.
 */
export const CANVAS_NOTE_COLORS = ["yellow", "blue", "green", "violet", "orange", "teal", "pink"] as const;
export const CanvasPlanItem = z.object({
  /** note: a short note; text: a longer text; table: rows (first row the header); mermaid: a diagram; swatch: colours; source: a numbered search result, quoted. */
  kind: z.enum(["note", "text", "table", "mermaid", "swatch", "source"]),
  text: z.string().max(4000).nullish(),
  color: z.enum(CANVAS_NOTE_COLORS).nullish(),
  rows: z
    .array(z.array(z.string().max(300)).max(8))
    .max(30)
    .nullish(),
  mermaid: z.string().max(8000).nullish(),
  colors: z
    .array(z.string().regex(/^#[0-9a-fA-F]{6}$/))
    .max(12)
    .nullish(),
  /** For a source: the number of the search result it quotes (1-based). */
  ref: z.number().int().min(1).max(20).nullish(),
});
export type CanvasPlanItem = z.infer<typeof CanvasPlanItem>;
export const CanvasPlan = z.object({
  /** What the assistant tells the person, in their language. */
  reply: z.string().max(1500),
  /** A canvas template to place, by its id, or null. */
  template: z.string().max(40).nullish(),
  /** With a template: up to four short texts per step, in the template's order. */
  fill: z
    .array(z.array(z.string().max(600)).max(4))
    .max(8)
    .nullish(),
  /** Without a template: sheets of parts. */
  sheets: z
    .array(z.object({ name: z.string().max(120), items: z.array(CanvasPlanItem).max(12) }))
    .max(6)
    .nullish(),
});
export type CanvasPlan = z.infer<typeof CanvasPlan>;

export const AskCanvasAssistant = z.object({
  instruction: z.string().trim().min(1).max(2000),
  /** What is selected on the canvas (or the canvas as a whole), as plain text. */
  context: z.string().max(12000).default(""),
  /** The templates the canvas offers: one line each, "id: name: step → step …". */
  catalogue: z.string().max(6000).default(""),
  /** The person's language. */
  language: Locale.default("de"),
  /** A correction from the preview: the plan shown, which the assistant changes as asked (ADR 0122). */
  previous: z.string().max(20000).optional(),
});
export type AskCanvasAssistant = z.infer<typeof AskCanvasAssistant>;
/** The plan, and the search results its source items quote (from the portal's own material only). */
export interface CanvasAssistantAnswer {
  plan: CanvasPlan;
  sources: { title: string }[];
}
/**
 * Whether the person may use the assistant in a room (ADR 0122), and whose AI serves them: trainers
 * their organisation's, Pro learners the platform's on their own quota, an organisation's learners
 * its own when it switched AI on for them; free-plan learners not at all; learners only where the
 * room's trainers allow it.
 */
export interface CanvasAssistantAccess {
  available: boolean;
  whose: "organisation" | "platform" | null;
  reason: "room_off" | "free_plan" | "org_off" | null;
}
/** How a tile shows it came from the assistant (ADR 0122): made by it, or made by it and then worked on. Neither can be taken off. */
export const CANVAS_AI_MARKS = ["made", "edited"] as const;
export type CanvasAiMark = (typeof CANVAS_AI_MARKS)[number];
