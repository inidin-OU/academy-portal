/** The stage of a live session: what a presenter shows, the prepared materials, and relayed whiteboard strokes. */
import { z } from "zod";
import type { Presentation } from "../presentations";
import type { Diagram } from "../diagrams";
import type { WhiteboardScene } from "../whiteboards";

/**
 * Something a presenter shows on the stage. Their camera becomes a small circle in the corner.
 * - screen: a shared screen, window or tab (through the media server);
 * - presentation: a presentation from the library or a course, at a slide (from 0);
 * - video: a Studio recording or a course video, played in step for everyone;
 * - reading: a course text;
 * - whiteboard: a board from Teach → Whiteboard, drawn on live (strokes go to the others as
 *   data messages through the media server; the board is saved as it goes);
 * - diagram: a diagram from Teach → Diagrams, read-only, at a step of its presentation (0 is the
 *   whole diagram, then one branch after the other, as the editor presents it).
 */
export type Presenting = {
  userId: string;
  name: string;
  startedAt: string;
} & PresentedContent;

/** What is on the stage, by kind, with where it stands (slide, video position, diagram step). */
export type PresentedContent =
  | { kind: "screen" }
  | { kind: "presentation"; presentationId: string; title: string; slide: number }
  | {
      kind: "video";
      videoAssetId: string;
      title: string;
      playing: boolean;
      /** Where the video was at `syncedAt`; while playing, viewers add the time since. */
      positionMs: number;
      syncedAt: string;
    }
  | { kind: "reading"; learningObjectId: string; title: string }
  | { kind: "whiteboard"; whiteboardId: string; title: string }
  | { kind: "diagram"; diagramId: string; title: string; step: number };

/** A presenter puts something on the stage: a screen, a presentation, a video, a course item, a board or a diagram. */
export const PresentRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("screen") }),
  z.object({
    kind: z.literal("presentation"),
    presentationId: z.uuid(),
    slide: z.number().int().min(0).max(10_000).default(0),
  }),
  z.object({ kind: z.literal("video"), videoAssetId: z.uuid() }),
  /** A course item: videos, presentations and texts can be shown. */
  z.object({ kind: z.literal("item"), learningObjectId: z.uuid() }),
  z.object({ kind: z.literal("whiteboard"), whiteboardId: z.uuid() }),
  z.object({ kind: z.literal("diagram"), diagramId: z.uuid() }),
]);
/** What to put on the stage, as sent. */
export type PresentRequest = z.input<typeof PresentRequest>;

/** Something prepared for a session: only these (and its course's items) go on its stage. */
export type LiveMaterialKind = "presentation" | "video" | "whiteboard" | "diagram" | "item";
/** One prepared material of a session, with what the list shows about it. */
export interface LiveMaterial {
  kind: LiveMaterialKind;
  id: string;
  title: string;
  /** For the list: a presentation's slides, a recording's length, a board's elements, a diagram's nodes. */
  slides?: number;
  durationMs?: number | null;
  elements?: number;
  nodes?: number;
  /** A course item: what it is (video, presentation, reading) and its module. */
  itemType?: string;
  module?: string;
}
const MaterialRef = z.object({
  kind: z.enum(["presentation", "video", "whiteboard", "diagram", "item"]),
  id: z.uuid(),
});
/** The whole prepared list, in order. */
export const SetLiveMaterialsRequest = z.object({ items: z.array(MaterialRef).max(100) });
/** The prepared list as sent. */
export type SetLiveMaterialsRequest = z.input<typeof SetLiveMaterialsRequest>;
/** Adds one at the end (in the room: an uploaded PDF, a new whiteboard). */
export const AddLiveMaterialRequest = MaterialRef;
/** The added material as sent. */
export type AddLiveMaterialRequest = z.input<typeof AddLiveMaterialRequest>;

/** The presenter moves on: another slide, play / pause / jump in the video, or a diagram's next step. */
export const PresentingUpdateRequest = z.union([
  z.object({ slide: z.number().int().min(0).max(10_000) }),
  z.object({ step: z.number().int().min(0).max(10_000) }),
  z.object({
    playing: z.boolean(),
    positionMs: z
      .number()
      .int()
      .min(0)
      .max(24 * 3600 * 1000),
  }),
]);
/** The presenter's move, as parsed. */
export type PresentingUpdateRequest = z.infer<typeof PresentingUpdateRequest>;

/**
 * What viewers need to show the presented content, with short-lived file and media addresses
 * (GET /v1/live-sessions/:id/presenting/content): only for what is on the stage right now.
 */
export type PresentedMaterial =
  | { kind: "presentation"; presentation: Presentation }
  | { kind: "video"; playbackUrl: string; posterUrl: string | null }
  | { kind: "reading"; title: string; body: string }
  /** The board as last saved; live strokes come on top as data messages. */
  | { kind: "whiteboard"; whiteboardId: string; scene: WhiteboardScene }
  /**
   * The diagram as saved, with the titles of what its nodes point to and its files (downloaded
   * through the session).
   */
  | { kind: "diagram"; diagram: Diagram };

/**
 * Strokes for the server to relay: to everyone in the session, or to one person (`to`, e.g. the
 * whole board for someone who just came in).
 */
export const RelayBoardRequest = z.object({
  update: z.object({
    whiteboardId: z.uuid(),
    elements: z.array(z.record(z.string(), z.unknown())).max(50_000),
    files: z.record(z.string().max(100), z.record(z.string(), z.unknown())).default({}),
    full: z.boolean().optional(),
  }),
  to: z.uuid().optional(),
});
/** The strokes to relay, as sent. */
export type RelayBoardRequest = z.input<typeof RelayBoardRequest>;

/**
 * A whiteboard data message (topic "board"): changed elements (deleted ones included, so
 * erasing travels too) and pictures the receiver may not have. `full`: the whole board, for
 * someone who just came in.
 */
export interface BoardUpdate {
  whiteboardId: string;
  elements: Record<string, unknown>[];
  files: Record<string, Record<string, unknown>>;
  full?: boolean;
}
