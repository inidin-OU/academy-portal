import type { Tx } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { assertMediaFits } from "../billing/plans.js";
import { HttpError } from "../errors.js";
import { lessonPictureKey, pictureSize, recordLessonPicture } from "./lesson-picture-files.js";
import { assetPrefix, enqueueMediaJob } from "./pipeline.js";

/**
 * A copy of a lesson's video for another lesson (a video belongs to one lesson): its own row and files, processed
 * again. Used by a course's translation and by copying a deep dive into another course (ADR 0559 addendum). Null when
 * the video has no source file any more.
 */
export async function copyVideoAsset(
  tx: Tx,
  store: ObjectStore,
  input: { tenantId: string; assetId: string; learningObjectId: string; createdBy: string },
): Promise<string | null> {
  const [a] = await tx<
    {
      originalFilename: string;
      contentType: string;
      sizeBytes: string;
      language: string;
      title: string | null;
      kind: string;
      sourceKey: string | null;
      captionsKey: string | null;
      aiProvider: string | null;
    }[]
  >`select original_filename, content_type, size_bytes, language, title, kind, source_key, captions_key, ai_provider from video_assets where id = ${input.assetId}`;
  if (!a?.sourceKey) return null;
  const [copy] = await tx<{ id: string }[]>`
    insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, language, created_by, title, kind, ai_provider)
    values (${input.tenantId}, ${input.learningObjectId}, ${a.originalFilename}, ${a.contentType}, ${a.sizeBytes}, ${a.language}, ${input.createdBy},
            ${a.title}, ${a.kind}, ${a.aiProvider})
    returning id
  `;
  const prefix = assetPrefix(input.tenantId, copy!.id);
  const copyFile = async (from: string | null, to: string) => {
    const stream = from ? await store.get(from) : null;
    if (!stream) return null;
    await store.put(to, stream);
    return to;
  };
  const sourceKey = await copyFile(a.sourceKey, `${prefix}/source`);
  const captionsKey = await copyFile(a.captionsKey, `${prefix}/captions.txt`);
  await tx`update video_assets set source_key = ${sourceKey}, captions_key = ${captionsKey}, status = 'queued', updated_at = now() where id = ${copy!.id}`;
  await enqueueMediaJob(tx, input.tenantId, copy!.id);
  return copy!.id;
}

/** Whether `bytes` more fit the organisation's media storage under its plan. */
async function mediaFits(tx: Tx, tenantId: string, bytes: number): Promise<boolean> {
  try {
    await assertMediaFits(tx, tenantId, bytes);
    return true;
  } catch (err) {
    if (err instanceof HttpError && err.code === "plan_quota_media") return false;
    throw err;
  }
}

/** A lesson picture's address in a lesson's content (ADR 0409, 0562). */
const PICTURE_URL = /\/v1\/lesson-pictures\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/[A-Za-z0-9_-]{16}\.(png|jpg)/g;

/**
 * A lesson's content for another course of the organisation (a translation, a deep dive copied, ADR 0562): every
 * picture of another course of the organisation it names gets a copy of its own in `courseId` (file, row with origin
 * `copy`), and the content names the copy. A picture of another organisation, or one that is gone, stays named as it
 * was (it shows to nobody who may not see it, ADR 0409). With the media storage full, a picture stays named as it was
 * too: the copy shows the original, which the sweep keeps while the copy names it. `copied` remembers what one run
 * copied already, so a picture shown in several lessons is copied once.
 */
export async function copyLessonPictures(
  tx: Tx,
  store: ObjectStore,
  input: {
    tenantId: string;
    courseId: string;
    content: Record<string, unknown>;
    copied: Map<string, string>;
    /** Whether `bytes` more fit the organisation's media storage (its plan's, by default). */
    fits?: (bytes: number) => Promise<boolean>;
  },
): Promise<Record<string, unknown>> {
  const text = JSON.stringify(input.content);
  const urls = new Set(
    [...text.matchAll(PICTURE_URL)]
      .filter(([, tenant, course]) => tenant === input.tenantId && course !== input.courseId)
      .map(([url]) => url),
  );
  if (!urls.size) return input.content;
  for (const url of urls) {
    if (input.copied.has(url)) continue;
    const fits = input.fits ?? ((bytes: number) => mediaFits(tx, input.tenantId, bytes));
    const copy = await copyPicture(tx, store, { ...input, fits, from: url.slice("/v1/".length) });
    if (copy) input.copied.set(url, copy);
  }
  return JSON.parse(text.replace(PICTURE_URL, (url) => input.copied.get(url) ?? url)) as Record<string, unknown>;
}

/** One picture's copy in the course, with its row; null when it is gone or the media storage is full. */
async function copyPicture(
  tx: Tx,
  store: ObjectStore,
  input: { tenantId: string; courseId: string; from: string; fits: (bytes: number) => Promise<boolean> },
): Promise<string | null> {
  const stream = await store.get(input.from);
  if (!stream) return null;
  const parts: Buffer[] = [];
  for await (const chunk of stream) parts.push(chunk as Buffer);
  const bytes = Buffer.concat(parts);
  if (!(await input.fits(bytes.length))) return null;
  const [source] = await tx<{ width: number; height: number; aiGenerated: boolean }[]>`
    select width, height, ai_generated from lesson_pictures where storage_key = ${input.from}`;
  const size = source ?? (await pictureSize(bytes));
  if (!size) return null;
  const ext = input.from.endsWith(".png") ? "png" : "jpg";
  const { storageKey, url } = lessonPictureKey(input.tenantId, input.courseId, ext);
  await store.put(storageKey, bytes);
  await recordLessonPicture(tx, {
    tenantId: input.tenantId,
    courseId: input.courseId,
    storageKey,
    bytes: bytes.length,
    width: size.width,
    height: size.height,
    source: "copy",
    ai: source?.aiGenerated ?? false,
    uploadedBy: null,
  });
  return url;
}
