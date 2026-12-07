/** The fields and permissions the teach tools share. */
import { z } from "zod";

/**
 * Teaching (ADR 0175). Course covers, versions, sources and ratings; programmes; question
 * banks; certificate templates; presentations, slide designs, diagrams, whiteboards and the media
 * library; AI video and DeepL helpers; lab tasks and grading; live sessions with their room, stage,
 * breakouts and Q&A; automation rules. Also the learner's side of lessons that sit under the same
 * paths: quizzes, checkpoints, policies, lab tasks, assignments and booking paid courses and
 * sessions. Paid steps and AI help say what they cost; answers and grades are always the person's own.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const paid = z
  .literal(true)
  .describe("Must be true: this costs money or AI budget. Tell the user what it costs and ask before setting it.");
export const empty = z.object({});
export const learn = "learn" as const;
export const teach = "teach" as const;
/** The host, presenters and administrators run a live session; mentors host mentoring rooms. */
export const host = ["teach", "mentor", "manageOrg"] as const;
export const hr = "manageHr" as const;
export const room = z.number().int().min(1).max(50).describe("Breakout room number");

/** Who or what goes on a live session's stage (the route checks the combination). */
export const PresentInput = z.object({
  id: id("Live session"),
  kind: z.enum(["presentation", "video", "item", "whiteboard", "diagram"]).describe("What to show"),
  presentationId: z.uuid().optional().describe("For kind presentation"),
  slide: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .optional()
    .describe("For kind presentation: the slide to start on (0 = first)"),
  videoAssetId: z.uuid().optional().describe("For kind video"),
  learningObjectId: z.uuid().optional().describe("For kind item: a course lesson (video, presentation or text)"),
  whiteboardId: z.uuid().optional().describe("For kind whiteboard"),
  diagramId: z.uuid().optional().describe("For kind diagram"),
});
/** One of: a slide, a diagram step, or play/pause with a position. */
export const PresentingUpdateInput = z.object({
  id: id("Live session"),
  slide: z.number().int().min(0).max(10_000).optional().describe("Go to this slide (presentation)"),
  step: z.number().int().min(0).max(10_000).optional().describe("Go to this step (diagram)"),
  playing: z.boolean().optional().describe("Play or pause (video); needs positionMs"),
  positionMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600 * 1000)
    .optional()
    .describe("Video position in milliseconds"),
});
