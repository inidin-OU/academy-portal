/**
 * The slide assistant of the presentation editor: a conversation with the organisation's AI about
 * the deck. It answers, lists facts when asked to research, and proposes actions the editor carries
 * out on the deck (undo takes them back): text or a table onto a slide, a new slide, a picture to
 * make, a made picture onto a slide. Slides are numbered as they are presented (their place on the path).
 */
import { z } from "zod";
import { ImageGenerator } from "./images";

export const slideAssistantActions = ["add_text", "add_table", "add_slide", "propose_image", "place_image"] as const;

/**
 * One action, flat so every AI provider's structured output can carry it; fields an action does not
 * use are null or empty.
 * - add_text: `heading` and/or `bullets`/`paragraph` onto slide `slide`.
 * - add_table: the table `table` (rows of cells, the first row its heading row) onto slide `slide`.
 * - add_slide: a new slide titled `heading` with `bullets`, after slide `slide` (null: at the end).
 * - propose_image: a picture to make from `prompt`, meant for slide `slide` (if named).
 * - place_image: the made picture `image` onto slide `slide`.
 */
export const SlideAssistantAction = z.object({
  type: z.enum(slideAssistantActions),
  slide: z.number().int().nullable(),
  heading: z.string().nullable(),
  bullets: z.array(z.string()),
  paragraph: z.string().nullable(),
  prompt: z.string().nullable(),
  image: z.string().nullable(),
  table: z.array(z.array(z.string())),
});
export type SlideAssistantAction = z.infer<typeof SlideAssistantAction>;

/** What the AI answers: its reply (Markdown), facts when it researched, actions when asked to change the deck. */
export const SlideAssistantOutput = z.object({
  reply: z.string(),
  facts: z.array(z.string()),
  actions: z.array(SlideAssistantAction),
});
export type SlideAssistantOutput = z.infer<typeof SlideAssistantOutput>;

/** A trainer's question or explicit request for proposals, with the editor context for answering it. */
export const SlideAssistantRequest = z.object({
  /** Older clients receive answers and facts. Only clients that can preview changes may request proposals. */
  mode: z.enum(["research", "propose"]).default("research"),
  /** The conversation so far, oldest first; the last message is the trainer's. */
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(8000) }))
    .min(1)
    .max(40),
  /** The slide open or chosen in the editor, if any (its number on the path). */
  slide: z.number().int().min(1).nullable().default(null),
  /** Pictures made in this conversation, which the trainer may put onto slides. */
  images: z
    .array(z.object({ id: z.string().trim().min(1).max(40), prompt: z.string().max(1000) }))
    .max(20)
    .default([]),
  /** The language the trainer writes in (for the reply), e.g. "de". */
  language: z.string().trim().min(2).max(10).default("de"),
});
export type SlideAssistantRequest = z.input<typeof SlideAssistantRequest>;

/** A picture for a slide, made by the organisation's picture generator from a description. */
export const SlideImageRequest = z.object({
  prompt: z.string().trim().min(3).max(1000),
  /** The generator to use; the first connected one when left out. */
  provider: ImageGenerator.optional(),
});
export type SlideImageRequest = z.input<typeof SlideImageRequest>;

export interface SlideImage {
  /** File name of the picture in the deck, for an image item. */
  image: string;
  generator: string;
}
