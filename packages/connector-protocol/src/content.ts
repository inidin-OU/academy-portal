import { z } from "zod";

/**
 * Content a connector sends for one item, by content type. A connector that prepares content
 * itself (extracted text, a parsed repository, a transcript) sends one of these as JSON; for
 * `document`, a source with `files_allowed` may instead send the file, which the portal reads.
 */
export const DocumentPayload = z.object({
  type: z.literal("document"),
  version: z.literal(1),
  /** The document as Markdown: headings become the outline its passages are cut along. */
  markdown: z.string().max(5_000_000),
  /** BCP 47 language tag, if the connector knows it. */
  language: z.string().max(16).optional(),
});

/** A repository or part of one (no portal processor yet). */
export const CodePayload = z.object({
  type: z.literal("code"),
  version: z.literal(1),
  files: z
    .array(
      z.object({
        path: z.string().max(2048),
        language: z.string().max(40).optional(),
        text: z.string().max(1_000_000),
      }),
    )
    .max(5000),
  readme: z.string().max(1_000_000).optional(),
});

const Segment = z.object({
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  text: z.string().max(10_000),
});

/** A video, as transcript and chapters (no portal processor yet). */
export const VideoPayload = z.object({
  type: z.literal("video"),
  version: z.literal(1),
  durationMs: z.number().int().min(0),
  language: z.string().max(16).optional(),
  transcript: z.array(Segment).max(100_000),
  chapters: z
    .array(z.object({ startMs: z.number().int().min(0), title: z.string().max(500) }))
    .max(1000)
    .default([]),
});

/** Audio or music, as metadata and transcript or lyrics (no portal processor yet). */
export const AudioPayload = z.object({
  type: z.literal("audio"),
  version: z.literal(1),
  durationMs: z.number().int().min(0),
  metadata: z.record(z.string().max(64), z.string().max(1000)).default({}),
  transcript: z.array(Segment).max(100_000).default([]),
});

export const ContentEnvelope = z.discriminatedUnion("type", [DocumentPayload, CodePayload, VideoPayload, AudioPayload]);
export type ContentEnvelope = z.infer<typeof ContentEnvelope>;
export type DocumentPayload = z.infer<typeof DocumentPayload>;
