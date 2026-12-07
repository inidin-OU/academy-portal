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
