// Lesson pictures (ADR 0562): what the API tells of them, their limits and a reading's own picture (ADR 0592).
import { z } from "zod";

/**
 * A picture in a course's lesson texts (ADR 0562): uploaded by its trainers, or from the organisation's own
 * material. A lesson's Markdown names it as `![what it shows](url)`.
 */
export interface LessonPicture {
  id: string;
  /** The address a lesson's text names it by: `/v1/lesson-pictures/<organisation>/<course>/<name>.<png|jpg>`. */
  url: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  source: "upload" | "knowledge" | "copy";
  /** Made by a model: its uploader said so, or its Content Credentials did (ADR 0317). */
  aiGenerated: boolean;
  /** How many lessons of the organisation name it now (a translated or copied course too); while any does, it is kept. */
  lessons: number;
  /** A recorded version of the course shows it: kept as evidence of what was learned. */
  inVersion: boolean;
}
/** Pictures for lesson texts: JPEG, PNG and WebP, at most this large (ADR 0562). */
export const LESSON_PICTURE_MAX_BYTES = 10 * 1024 * 1024;
export const LESSON_PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** A lesson picture's address, as the API serves it: `/v1/lesson-pictures/<organisation>/<course>/<name>.<png|jpg>`. */
export const LESSON_PICTURE_PATH =
  /^\/v1\/lesson-pictures\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16}\.(png|jpg)$/;

/** Where a reading's own picture stands (ADR 0592): above the text, or beside it on a wide screen (above it on a phone). */
export const stagePicturePlacements = ["top", "side"] as const;

/**
 * A reading's own picture (ADR 0592): one of the course's lesson pictures, its description for screen readers (empty:
 * only decoration) and where it stands. It is shown in the course's design, never with colours of its own.
 */
export const StagePicture = z.object({
  url: z.string().regex(LESSON_PICTURE_PATH),
  alt: z.string().trim().max(250).default(""),
  placement: z.enum(stagePicturePlacements).default("top"),
});
/** A reading's own picture as stored. */
export type StagePicture = z.infer<typeof StagePicture>;
