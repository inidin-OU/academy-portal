import { z } from "zod";

export const videoStatuses = ["uploading", "queued", "processing", "ready", "failed"] as const;
export type VideoStatus = (typeof videoStatuses)[number];

/** Languages the transcript search understands; anything else is indexed without stemming. */
export const transcriptLanguages = ["en", "de", "fr", "es", "it", "nl", "pt"] as const;

export const mediaKinds = ["video", "audio"] as const;
export type MediaKind = (typeof mediaKinds)[number];

export const CreateVideoRequest = z.object({
  filename: z.string().min(1).max(255),
  /** Video, or sound only (a voice recording, a podcast). */
  contentType: z.string().regex(/^(video|audio)\//, "must be a video or audio content type"),
  sizeBytes: z.number().int().positive(),
  learningObjectId: z.uuid().optional(),
  language: z.string().min(2).max(8).default("en"),
  /** Name in the Studio library. */
  title: z.string().trim().min(1).max(200).optional(),
  /** Off: no speech recognition, for a clip that is only shown (it is ready sooner). */
  transcribe: z.boolean().default(true),
  /**
   * Made by a model elsewhere: an AI avatar's provider (say, Synthesia's own web app), or `other`
   * for any other AI tool (ADR 0317). Marked as AI-generated like the Studio's own.
   */
  aiProvider: z.enum(["heygen", "synthesia", "other"]).optional(),
});
export type CreateVideoRequest = z.input<typeof CreateVideoRequest>;

export const UpdateVideoRequest = z.object({ title: z.string().trim().min(1).max(200) });
export type UpdateVideoRequest = z.infer<typeof UpdateVideoRequest>;

/** One part of an edited recording: a stretch of a source recording. */
export const EditSegment = z
  .object({
    assetId: z.uuid(),
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
  })
  .refine((s) => s.endMs - s.startMs >= 100, { message: "a part must be at least 0.1 s long", path: ["endMs"] });
export type EditSegment = z.infer<typeof EditSegment>;

/** Renders a new version from parts of one or more recordings, in this order. */
export const RenderVideoRequest = z.object({
  title: z.string().trim().min(1).max(200),
  segments: z.array(EditSegment).min(1).max(100),
});
export type RenderVideoRequest = z.infer<typeof RenderVideoRequest>;

/** Puts a library recording into a course section as a new video item. */
export const InsertVideoRequest = z.object({
  moduleId: z.uuid(),
  title: z.string().trim().min(1).max(200),
});
export type InsertVideoRequest = z.infer<typeof InsertVideoRequest>;

export interface Chapter {
  position: number;
  startMs: number;
  endMs: number;
  title: string;
}

export interface TranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export interface VideoAsset {
  id: string;
  learningObjectId: string | null;
  status: VideoStatus;
  kind: MediaKind;
  /** Name in the Studio library, or null (then show the file name). */
  title: string | null;
  originalFilename: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  language: string;
  hasCaptions: boolean;
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  /** Relative to the API origin; signed and short-lived. Present when ready. */
  playbackUrl: string | null;
  thumbnailUrl: string | null;
  /** Picture of the sound wave across the whole recording (PNG), when it has sound. */
  waveformUrl: string | null;
  /** For an edited version: the recording it was cut from, and its parts. */
  derivedFrom: string | null;
  edits: EditSegment[] | null;
  /** Made by an AI video provider (heygen, synthesia): shown to learners as AI-generated. */
  aiProvider: string | null;
  /**
   * A person it shows (an avatar or a voice) revoked their consent (ADR 0315, KI-08): hidden from
   * learners until the organisation deletes or replaces it. The time it was marked, else null.
   */
  likenessRevokedAt: string | null;
}

/** A recording in the Studio library, with where it is used. */
export interface LibraryItem extends VideoAsset {
  createdBy: string | null;
  usedIn: { learningObjectId: string; title: string; courseId: string; courseTitle: string } | null;
}

/** Subtitles in another language (translated with DeepL), timed like the transcript. */
export interface CaptionTrack {
  /** DeepL target code, e.g. DE, EN-GB. */
  language: string;
  segments: TranscriptSegment[];
}

export interface VideoDetail extends VideoAsset {
  chapters: Chapter[];
  transcript: TranscriptSegment[];
  captionTracks: CaptionTrack[];
}

export interface SearchHit {
  videoAssetId: string;
  learningObjectId: string;
  learningObjectTitle: string;
  courseId: string;
  courseTitle: string;
  startMs: number;
  endMs: number;
  /** Matched terms are wrapped in \u0002 … \u0003; render them as highlights, everything else as text. */
  snippet: string;
}

export const HIGHLIGHT_START = "\u0002";
export const HIGHLIGHT_END = "\u0003";
