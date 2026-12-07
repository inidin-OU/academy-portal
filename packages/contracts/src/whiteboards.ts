import { z } from "zod";
import type { PresentationUse } from "./presentations";

/**
 * Whiteboards (Unterrichten → Whiteboard): drawings and diagrams made with Excalidraw. The scene is
 * Excalidraw's own data, kept as it is: its elements, the parts of the view worth keeping
 * (background, grid) and the pictures placed on it (data URLs).
 */
export const WhiteboardScene = z.object({
  elements: z.array(z.record(z.string(), z.unknown())).max(50_000),
  appState: z.record(z.string(), z.unknown()).default({}),
  files: z.record(z.string().max(100), z.record(z.string(), z.unknown())).default({}),
});
export type WhiteboardScene = z.infer<typeof WhiteboardScene>;

const title = z.string().trim().min(1).max(200);

export const CreateWhiteboardRequest = z.object({ title });
export type CreateWhiteboardRequest = z.input<typeof CreateWhiteboardRequest>;

export const UpdateWhiteboardRequest = z.object({
  title: title.optional(),
  scene: WhiteboardScene.optional(),
  /** Whoever saves says: the pictures new in this scene were made with AI (ADR 0320). They are marked for good. */
  aiPictures: z.boolean().optional(),
});
export type UpdateWhiteboardRequest = z.input<typeof UpdateWhiteboardRequest>;

/** A course item that shows a whiteboard. */
export type WhiteboardUse = PresentationUse;

export interface WhiteboardSummary {
  id: string;
  title: string;
  /** Drawn elements (deleted ones not counted). */
  elementCount: number;
  createdBy: string | null;
  updatedAt: string;
  /** Course items that show the board; it can't be deleted while there are any. Empty for learners. */
  usedIn: WhiteboardUse[];
}

export interface Whiteboard extends WhiteboardSummary {
  scene: WhiteboardScene;
}

/** Content of a whiteboard item in a course: learners see the board as it is now, without changing it. */
export const WhiteboardContent = z.object({ whiteboardId: z.uuid() });
export type WhiteboardContent = z.infer<typeof WhiteboardContent>;

/** The words written on a board (text elements, labels), for search and the AI learning companion. */
export function whiteboardText(scene: { elements?: unknown }): string {
  const elements = Array.isArray(scene.elements) ? (scene.elements as Record<string, unknown>[]) : [];
  return elements
    .filter((e) => e.type === "text" && !e.isDeleted)
    .map((e) => String(e.originalText ?? e.text ?? "").trim())
    .filter(Boolean)
    .join("\n");
}
