import type { Readable } from "node:stream";
import { withTenant, type Sql } from "../db/client.js";
import { appendEvent } from "../events/outbox.js";
import type { ObjectStore } from "../storage/store.js";
import { assetPrefix, enqueueMediaJob } from "./pipeline.js";

export interface IngestInput {
  tenantId: string;
  userId: string;
  learningObjectId: string | null;
  filename: string;
  contentType: string;
  language: string;
  body: Readable;
  maxBytes: number;
  /** Name in the Studio library. */
  title?: string;
  /** Made by an AI video provider (heygen, synthesia): marked as AI-generated. */
  aiProvider?: string;
  /** WebVTT or SRT subtitles: used instead of speech recognition. */
  captions?: string | null;
}

/**
 * Stores a complete video file and queues it for processing, in one go. Used
 * where the bytes are already in hand (live-session recordings); interactive
 * uploads use the two-step create + PUT flow instead.
 */
export async function ingestVideo(
  sql: Sql,
  store: ObjectStore,
  input: IngestInput,
): Promise<{ videoAssetId: string; bytes: number }> {
  const ctx = { tenantId: input.tenantId };
  const [asset] = await withTenant(
    sql,
    ctx,
    (tx) => tx<{ id: string }[]>`
    insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, language, created_by, title, ai_provider)
    values (${input.tenantId}, ${input.learningObjectId}, ${input.filename}, ${input.contentType}, 1, ${input.language}, ${input.userId},
            ${input.title ?? null}, ${input.aiProvider ?? null})
    returning id
  `,
  );
  const id = asset!.id;
  const key = `${assetPrefix(input.tenantId, id)}/source`;
  try {
    const { bytes } = await store.put(key, input.body, { maxBytes: input.maxBytes });
    if (bytes === 0) throw new Error("empty recording");
    // Subtitles go in before processing, so the first run uses them instead of speech recognition.
    const captionsKey = input.captions?.trim() ? `${assetPrefix(input.tenantId, id)}/captions.txt` : null;
    if (captionsKey) await store.put(captionsKey, input.captions!);
    await withTenant(sql, ctx, async (tx) => {
      await tx`
        update video_assets set source_key = ${key}, size_bytes = ${bytes}, captions_key = ${captionsKey}, status = 'queued', updated_at = now()
        where id = ${id}
      `;
      await enqueueMediaJob(tx, input.tenantId, id);
      await appendEvent(
        tx,
        input.tenantId,
        "video.uploaded",
        { videoAssetId: id, learningObjectId: input.learningObjectId, sizeBytes: bytes },
        `videos/${id}`,
      );
    });
    return { videoAssetId: id, bytes };
  } catch (err) {
    await withTenant(sql, ctx, (tx) => tx`delete from video_assets where id = ${id}`);
    await store.deletePrefix(assetPrefix(input.tenantId, id));
    throw err;
  }
}
