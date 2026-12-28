// Lesson pictures uploaded in the editor: checked, prepared, marked as AI-made where so, stored and swept.
import { randomBytes } from "node:crypto";
import type Sharp from "sharp";
import { LESSON_PICTURE_MAX_BYTES } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { scanUpload } from "../security/upload-scan.js";
import { inspectCredentials, markUploadedMedia, type ContentCredentialsConfig } from "./provenance.js";
import { ignoreDeleteFailure, warnIgnored } from "../logging/ignored.js";

/**
 * The files of lesson pictures (ADR 0562): what a trainer uploads in the Markdown editor is checked and drawn anew
 * on the server, so no uploaded byte is ever served as it came. Only JPEG, PNG and WebP come in, recognised by their
 * first bytes and the decoder's own reading (never SVG or other markup); the decoder refuses more pixels than
 * INPUT.pixels; only the first frame of an animation is taken. The picture is turned upright, fitted into
 * OUTPUT.edge and encoded as JPEG, or as PNG where it has transparency, without any of the input's metadata
 * (EXIF with its place and camera, XMP, comments). Its name is random; the uploaded file's name is never kept.
 */

export const INPUT = {
  /** An uploaded picture's bytes. */
  bytes: LESSON_PICTURE_MAX_BYTES,
  /** Its pixels (width × height): a small file that unpacks into a huge picture is refused before it is drawn. */
  pixels: 40_000_000,
} as const;
export const OUTPUT = {
  /** The longer side of a kept picture. */
  edge: 2560,
  /** A kept picture's bytes, at most. */
  bytes: 8 * 1024 * 1024,
} as const;

export type LessonPictureExt = "jpg" | "png";
export const PICTURE_CONTENT_TYPES: Record<LessonPictureExt, string> = { jpg: "image/jpeg", png: "image/png" };

/** Why an upload isn't taken: not a picture we read, or too large. */
export class PictureRefused extends Error {
  constructor(
    readonly code: "unsupported_image" | "image_too_large",
    message: string,
  ) {
    super(message);
  }
}

type InputType = "jpeg" | "png" | "webp";
/** A picture's type by its first bytes; null for anything else. */
export function inputType(b: Buffer): InputType | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "png";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  return null;
}

let sharp: typeof Sharp | null = null;
/** The decoder, loaded on the first picture; no cache of decoded pictures: each upload is used once. */
async function decoder(): Promise<typeof Sharp> {
  if (!sharp) {
    const lib = (await import("sharp")).default;
    lib.cache(false);
    sharp = lib;
  }
  return sharp;
}

export interface PreparedPicture {
  data: Buffer;
  ext: LessonPictureExt;
  width: number;
  height: number;
}

/** An uploaded picture, checked and drawn anew (see above). Throws PictureRefused for anything else. */
export async function preparePicture(input: Buffer): Promise<PreparedPicture> {
  if (input.length > INPUT.bytes)
    throw new PictureRefused("image_too_large", `the picture is larger than ${INPUT.bytes / 1024 / 1024} MB`);
  const type = inputType(input);
  if (!type) throw new PictureRefused("unsupported_image", "use a JPEG, PNG or WebP picture");
  const lib = await decoder();
  const decode = () =>
    lib(input, { limitInputPixels: INPUT.pixels, failOn: "error", animated: false, sequentialRead: true });
  let meta: Awaited<ReturnType<ReturnType<typeof Sharp>["metadata"]>>;
  try {
    // Only the header is read here (nothing is drawn), so its size is checked below, as too large rather than unreadable.
    meta = await lib(input, { limitInputPixels: false, failOn: "error", animated: false }).metadata();
  } catch {
    throw new PictureRefused("unsupported_image", "the picture can't be read");
  }
  if (meta.format !== type) throw new PictureRefused("unsupported_image", "the picture isn't what its first bytes say");
  const { width = 0, height = 0 } = meta;
  if (width < 1 || height < 1) throw new PictureRefused("unsupported_image", "the picture can't be read");
  if (width * height > INPUT.pixels)
    throw new PictureRefused("image_too_large", `the picture has more than ${INPUT.pixels / 1_000_000} million pixels`);
  const ext: LessonPictureExt = meta.hasAlpha ? "png" : "jpg";
  try {
    const drawn = decode()
      .rotate()
      .resize({ width: OUTPUT.edge, height: OUTPUT.edge, fit: "inside", withoutEnlargement: true });
    const { data, info } = await (
      ext === "png"
        ? drawn.png({ compressionLevel: 9, adaptiveFiltering: true })
        : drawn.flatten({ background: "#ffffff" }).jpeg({ quality: 85, mozjpeg: true })
    ).toBuffer({ resolveWithObject: true });
    if (data.length > OUTPUT.bytes)
      throw new PictureRefused("image_too_large", "the picture stays too large; use a smaller one");
    return { data, ext, width: info.width, height: info.height };
  } catch (err) {
    if (err instanceof PictureRefused) throw err;
    throw new PictureRefused("unsupported_image", "the picture can't be read");
  }
}

/** A kept picture's width and height from its header (nothing drawn); null when the decoder can't read it. */
export async function pictureSize(bytes: Buffer): Promise<{ width: number; height: number } | null> {
  const lib = await decoder();
  try {
    const { width, height } = await lib(bytes, { limitInputPixels: false, failOn: "error" }).metadata();
    return width && height ? { width, height } : null;
  } catch {
    return null;
  }
}

/**
 * An upload made ready to keep: scanned for malware first (ADR 0407), drawn anew, and marked as made by a model
 * where its uploader says so or its Content Credentials say so (ADR 0317): the new file then carries the portal's
 * own (drawing it anew drops the ones it came with).
 */
export async function uploadedPicture(
  config: ContentCredentialsConfig,
  input: Buffer,
  declaredAi: boolean,
): Promise<PreparedPicture & { ai: boolean }> {
  await scanUpload(input, "upload");
  const prepared = await preparePicture(input);
  const seen = declaredAi
    ? null
    : await inspectCredentials(config, input).catch(
        warnIgnored(
          "media.c2pa-inspect",
          "a file's content credentials couldn't be read: it counts as having none",
          null,
        ),
      );
  const ai = declaredAi || (seen?.ai ?? false);
  if (!ai) return { ...prepared, ai };
  const marked = await markUploadedMedia(config, prepared.data, { declaredAi: true });
  return { ...prepared, data: marked.data, ai: true };
}

/** Where a lesson picture lies, and the address a lesson's text names it by. */
export function lessonPictureKey(tenantId: string, courseId: string, ext: LessonPictureExt) {
  const file = `${tenantId}/${courseId}/${randomBytes(12).toString("base64url")}.${ext}`;
  return { storageKey: `lesson-pictures/${file}`, url: `/v1/lesson-pictures/${file}` };
}

/** Records a picture already in the store under `storageKey` (its row: size, origin, who). */
export async function recordLessonPicture(
  tx: Tx,
  input: {
    tenantId: string;
    courseId: string;
    storageKey: string;
    bytes: number;
    width: number;
    height: number;
    source: "upload" | "knowledge" | "copy";
    ai: boolean;
    uploadedBy: string | null;
  },
): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    insert into lesson_pictures (tenant_id, course_id, storage_key, size_bytes, width, height, source, ai_generated, uploaded_by)
    values (${input.tenantId}, ${input.courseId}, ${input.storageKey}, ${input.bytes}, ${input.width}, ${input.height},
            ${input.source}, ${input.ai}, ${input.uploadedBy})
    returning id`;
  return row?.id ?? "";
}

/** Keeps a prepared picture of the course: its file in the store, then its row. Answers the address and the row. */
export async function keepLessonPicture(
  deps: { sql: Sql; store: ObjectStore },
  input: {
    tenantId: string;
    courseId: string;
    picture: PreparedPicture;
    source: "upload" | "knowledge" | "copy";
    ai: boolean;
    uploadedBy: string | null;
  },
): Promise<{ id: string; url: string }> {
  const { storageKey, url } = lessonPictureKey(input.tenantId, input.courseId, input.picture.ext);
  await deps.store.put(storageKey, input.picture.data);
  try {
    const id = await withTenant(deps.sql, { tenantId: input.tenantId }, (tx) =>
      recordLessonPicture(tx, {
        ...input,
        storageKey,
        bytes: input.picture.data.length,
        width: input.picture.width,
        height: input.picture.height,
      }),
    );
    return { id, url };
  } catch (err) {
    await deps.store.deletePrefix(storageKey).catch(ignoreDeleteFailure);
    throw err;
  }
}

/** How long a picture stays after no lesson and no recorded version of its course names it any more (ADR 0562). */
export const UNUSED_DAYS = 30;

/**
 * The daily sweep of lesson pictures (ADR 0562): a picture a lesson (also one in the trash), a recorded version or an
 * open revision of a lesson anywhere in its organisation names is in use (a translated or copied course names the
 * pictures of the course it came from); one that isn't is marked, and removed with its file once it has been unused for
 * UNUSED_DAYS. A picture younger than a day is left alone (uploaded, the lesson not saved yet). Runs on the owner
 * connection, for every organisation. Answers how many it removed.
 */
export async function sweepLessonPictures(sql: Sql, store: ObjectStore, now: Date = new Date()): Promise<number> {
  await sql`
    update lesson_pictures p set unreferenced_since = case when u.used then null else coalesce(p.unreferenced_since, ${now}) end
    from (
      select p2.id,
        -- Any course of the organisation: a translated or copied course names the source course's pictures.
        exists (select 1 from learning_objects lo
                where lo.tenant_id = p2.tenant_id and position('/v1/' || p2.storage_key in lo.content::text) > 0)
        or exists (select 1 from course_versions v
                   where v.tenant_id = p2.tenant_id and position('/v1/' || p2.storage_key in v.snapshot::text) > 0)
        or exists (select 1 from lesson_revisions r
                   where r.tenant_id = p2.tenant_id and r.status in ('queued', 'running', 'ready')
                     and position('/v1/' || p2.storage_key in coalesce(r.body, '')) > 0) as used
      from lesson_pictures p2 where p2.created_at < ${now}::timestamptz - interval '1 day'
    ) u
    -- Only where it changes: used and marked (clear it), unused and not marked (mark it).
    where u.id = p.id and u.used = (p.unreferenced_since is not null)`;
  const gone = await sql<{ storageKey: string }[]>`
    delete from lesson_pictures
    where unreferenced_since < ${now}::timestamptz - make_interval(days => ${UNUSED_DAYS})
    returning storage_key`;
  for (const g of gone) await store.deletePrefix(g.storageKey).catch(ignoreDeleteFailure);
  return gone.length;
}
