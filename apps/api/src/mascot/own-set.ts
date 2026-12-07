// The checks of a set's files and manifest kept in step with the console's copy (Academy-admin:
// apps/api/src/mascot.ts): the same limits, the same WebM check, the same speech loop trio, so a set
// an organisation uploads (ADR 0370) has the shape and the limits of the operator's (ADR 0365, 0369).

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { INPUT, PictureError, reencode, slotFiles, type MadeFile } from "./images.js";
import { altWithName } from "./alt.js";
import { slotFileNames, slotSpec, STILL_SCALE } from "./slots.js";
import { MAX_LANGUAGES, TextOrigin } from "./texts.js";

/** The limits of a set: file sizes, picture edges and text lengths. */
export const LIMITS = {
  /** A still (WebP or PNG) and a speech loop's WebM, as stored. */
  still: 300 * 1024,
  webm: 300 * 1024,
  /** A speech loop's frames as one picture, as stored. */
  sprite: 800 * 1024,
  /** A whole set. */
  set: 25 * 1024 * 1024,
  /** Edge of a picture of a set in pixels. */
  pixels: 2048,
  /** A picture for one slot, before it is made into the set's files. */
  upload: INPUT.bytes,
  /** A speech loop's sprite before it is encoded anew. */
  spriteUpload: 2 * 1024 * 1024,
  /** The text about the figure, per language. */
  about: 2000,
  /** A slot's alt text, per language. */
  alt: 200,
} as const;

/** A slot's name. */
export const SLOT = /^[a-z][a-z0-9.-]{0,60}$/;
/** A speech loop's variant name. */
export const VARIANT = /^[a-z][a-z0-9-]{0,30}$/;
const FILE_NAME = /^[a-z0-9.-]{1,80}\.(webp|png|webm)$/;
const Language = z.string().regex(/^[a-z]{2}$/, "a two-letter language");

/** Plain text: no markup, no links (the learning assistant reads it about itself), lines kept. */
const plainText = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => s.replace(/\r\n?/g, "\n").trim())
    .refine((s) => s.length <= max, `at most ${max} characters`)
    .refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s), "no control characters")
    .refine((s) => !/<\s*\/?\s*[a-z!?]/i.test(s), "no HTML")
    .refine(
      (s) => !/\]\s*\(|https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|eu|io|de|ee|fr|es|it|info|app|dev)\b/i.test(s),
      "no links or web addresses",
    );
/** What the figure is, its character and its story, per language; `origin`: where each language's text came from (texts.ts). */
export const Persona = z.object({
  about: z
    .record(Language, plainText(LIMITS.about))
    .refine((a) => Object.keys(a).length <= MAX_LANGUAGES, `at most ${MAX_LANGUAGES} languages`),
  origin: TextOrigin.optional(),
});

const Frame = z.object({ ms: z.number().int().min(20).max(2000), mouth: z.number().int().min(1).max(3) });

/** A set as the portal stores it: what mascot.ts reads, with the list of its files. */
export interface Manifest {
  stillScale: number;
  stills: Record<
    string,
    { alt: Record<string, string>; altOrigin?: TextOrigin; files: Record<string, string>; png?: Record<string, string> }
  >;
  speech: {
    variant: string;
    durationMs?: number;
    frames: { ms: number; mouth: number }[];
    files: Record<string, { webm: string; sprite: string; columns: number; rows: number }>;
  }[];
  persona?: { about: Record<string, string>; origin?: TextOrigin };
  files: { path: string; sha256: string; bytes: number }[];
}
/** A draft (a folder being sent): what has changed in it so far. */
export type Pending = Manifest & { draft?: { slots: string[]; speech: string[] } };
/** A file of the set as it is stored: its name, type and bytes. */
export type StoredFile = { name: string; type: "image/webp" | "image/png" | "video/webm"; bytes: Buffer };
type Kind = "still" | "webm" | "sprite";

/** A set with nothing in it. */
export const emptySet = (): Manifest => ({ stillScale: STILL_SCALE, stills: {}, speech: [], files: [] });
/** A new version name: the time in base 36 and a few random bytes. */
export const newVersion = () => `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Which files the manifest names, and as what. */
function namedFiles(m: Pick<Manifest, "stills" | "speech">): Map<string, Kind> {
  const named = new Map<string, Kind>();
  for (const s of Object.values(m.stills)) {
    for (const n of Object.values(s.files)) named.set(n, "still");
    for (const n of Object.values(s.png ?? {})) named.set(n, "still");
  }
  for (const v of m.speech)
    for (const f of Object.values(v.files)) {
      named.set(f.webm, "webm");
      named.set(f.sprite, "sprite");
    }
  return named;
}

/** What is wrong with a manifest beyond its shape: the file list and the names must agree, sizes must fit. */
export function manifestProblem(m: Manifest): string | null {
  const named = namedFiles(m);
  const listed = new Set<string>();
  let total = 0;
  for (const f of m.files) {
    if (listed.has(f.path)) return `${f.path} is listed twice`;
    listed.add(f.path);
    const kind = named.get(f.path);
    if (!kind) return `${f.path} is listed but no slot or speech loop names it`;
    if (f.bytes > LIMITS[kind]) return `${f.path} is larger than ${LIMITS[kind] / 1024} KB`;
    total += f.bytes;
  }
  for (const n of named.keys()) if (!listed.has(n)) return `${n} is named but not in the file list`;
  if (total > LIMITS.set) return `the set is larger than ${LIMITS.set / 1024 / 1024} MB`;
  return null;
}

/** An EBML variable-length number at `at`: its value and length, or null; `unknown` for a size of all ones. */
function vint(b: Buffer, at: number, keepMarker = false): { value: number; length: number; unknown: boolean } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || at + length > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let ones = (first & (0xff >> length)) === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + b[at + i]!;
    ones &&= b[at + i] === 0xff;
  }
  return { value, length, unknown: !keepMarker && ones };
}

/** The EBML elements between `start` and `end`: their id, and where their data starts and ends. */
function* elements(b: Buffer, start: number, end: number): Generator<{ id: number; from: number; to: number }> {
  let at = start;
  while (at < end) {
    const id = vint(b, at, true);
    if (!id) return;
    const len = vint(b, at + id.length);
    if (!len) return;
    const from = at + id.length + len.length;
    const to = len.unknown ? end : Math.min(end, from + len.value);
    yield { id: id.value, from, to };
    if (len.unknown) return;
    at = from + len.value;
  }
}

/** Whether the bytes start with an EBML header whose DocType is "webm". */
export function isWebm(b: Buffer): boolean {
  if (b.length < 8 || b.readUInt32BE(0) !== 0x1a45dfa3) return false;
  const size = vint(b, 4);
  if (!size) return false;
  const end = Math.min(b.length, 4 + size.length + size.value);
  for (const e of elements(b, 4 + size.length, end)) {
    if (e.id === 0x4282) return b.toString("ascii", e.from, e.to).replace(/\0+$/, "") === "webm";
  }
  return false;
}

const uint = (b: Buffer, from: number, to: number) => {
  let v = 0;
  for (let i = from; i < to && i < from + 6; i++) v = v * 256 + b[i]!;
  return v;
};

/** A TrackEntry's codec and pixels (Video → PixelWidth, PixelHeight); 0 pixels where it has no picture. */
function trackVideo(b: Buffer, track: { from: number; to: number }): { codec: string; width: number; height: number } {
  let codec = "";
  let width = 0;
  let height = 0;
  for (const f of elements(b, track.from, track.to)) {
    if (f.id === 0x86) codec = b.toString("ascii", f.from, f.to).replace(/\0+$/, "");
    if (f.id === 0xe0) {
      for (const v of elements(b, f.from, f.to)) {
        if (v.id === 0xb0) width = uint(b, v.from, v.to);
        if (v.id === 0xba) height = uint(b, v.from, v.to);
      }
    }
  }
  return { codec, width, height };
}

/** A WebM's first video track: its codec and its pixels (Segment → Tracks → TrackEntry → Video). */
export function webmVideo(b: Buffer): { codec: string; width: number; height: number } | null {
  if (!isWebm(b)) return null;
  const header = vint(b, 4)!;
  for (const top of elements(b, 4 + header.length + header.value, b.length)) {
    if (top.id !== 0x18538067) continue;
    for (const part of elements(b, top.from, top.to)) {
      // A cluster before the tracks: not how a file is written.
      if (part.id === 0x1f43b675) return null;
      if (part.id !== 0x1654ae6b) continue;
      for (const track of elements(b, part.from, part.to)) {
        if (track.id !== 0xae) continue;
        const video = trackVideo(b, track);
        if (video.width && video.height) return video;
      }
      return null;
    }
  }
  return null;
}

const speechInvalid = (message: string) => new HttpError(400, "mascot_speech_invalid", message);

/** A speech loop's frames from its timing.json (`duration_ms`, `mouth_state`) or as the manifest has them (`ms`, `mouth`). */
export function speechFrames(timing: unknown): { ms: number; mouth: number }[] {
  const list = (timing as { frames?: unknown } | null)?.frames ?? timing;
  if (!Array.isArray(list)) throw speechInvalid("timing: a list of frames");
  const frames = list.map(
    (f: { ms?: unknown; duration_ms?: unknown; mouth?: unknown; mouth_state?: unknown } | null) => ({
      ms: f?.ms ?? f?.duration_ms,
      mouth: f?.mouth ?? f?.mouth_state,
    }),
  );
  const parsed = z.array(Frame).min(1).max(64).safeParse(frames);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw speechInvalid(`frames.${issue.path.join(".")}: ${issue.message}`);
  }
  return parsed.data;
}

/**
 * A speech loop's files from its prepared trio: the WebM (VP9, square, checked by its bytes and kept
 * as it is, since there is no video encoder here), the sprite (its frames left to right, then top
 * to bottom; encoded anew) and the frames' timing.
 */
export async function speechLoop(
  variant: string,
  timing: unknown,
  webm: Buffer,
  sprite: Buffer,
): Promise<{ entry: Manifest["speech"][number]; files: StoredFile[] }> {
  const frames = speechFrames(timing);
  if (webm.length > LIMITS.webm) throw speechInvalid(`the WebM is larger than ${LIMITS.webm / 1024} KB`);
  if (/^\s*</.test(webm.subarray(0, 64).toString("utf8")))
    throw speechInvalid("SVG and other markup are never accepted");
  const video = webmVideo(webm);
  if (!video) throw speechInvalid("not a WebM file with a video track");
  if (video.codec !== "V_VP9") throw speechInvalid("the WebM must be VP9 (with alpha)");
  if (video.width !== video.height || video.width < 16 || video.width > 1024)
    throw speechInvalid("the WebM must be square, 16 to 1024 pixels");
  const size = video.width;
  let made: Awaited<ReturnType<typeof reencode>>;
  try {
    made = await reencode(sprite, "webp", LIMITS.sprite, LIMITS.pixels);
  } catch (err) {
    if (err instanceof PictureError) throw speechInvalid(`the sprite: ${err.message}`);
    throw err;
  }
  const columns = made.width / size;
  const rows = made.height / size;
  if (
    !Number.isInteger(columns) ||
    !Number.isInteger(rows) ||
    columns > 64 ||
    rows > 64 ||
    columns * rows < frames.length
  ) {
    throw speechInvalid(
      `the sprite must be whole frames of ${size} × ${size} pixels, with room for all ${frames.length}`,
    );
  }
  const names = { webm: `speech.${variant}.${size}.webm`, sprite: `speech.${variant}.${size}.sprite.webp` };
  return {
    entry: {
      variant,
      durationMs: frames.reduce((s, f) => s + f.ms, 0),
      frames,
      files: { [String(size)]: { ...names, columns, rows } },
    },
    files: [
      { name: names.webm, type: "video/webm", bytes: webm },
      { name: names.sprite, type: "image/webp", bytes: made.bytes },
    ],
  };
}

/** A slot's files from the picture sent: every byte re-encoded (images.ts). */
export async function slotPictures(
  slot: string,
  bytes: unknown,
): Promise<{ files: MadeFile[]; names: ReturnType<typeof slotFileNames> }> {
  const spec = slotSpec(slot);
  if (!spec) throw new HttpError(404, "mascot_slot_unknown", "there is no such slot");
  if (!Buffer.isBuffer(bytes) || !bytes.length)
    throw new HttpError(400, "mascot_file_empty", "send the picture's bytes as application/octet-stream");
  const names = slotFileNames(spec);
  try {
    return { files: await slotFiles(spec, bytes, names, LIMITS.still), names };
  } catch (err) {
    if (err instanceof PictureError) throw new HttpError(400, "mascot_picture_invalid", err.message);
    throw err;
  }
}

/** A slot's entry in the manifest: the alt texts stay; a slot new to the set gets the default ones with the figure's name. */
export function slotEntry(
  m: Manifest,
  slot: string,
  figure: string,
  names: ReturnType<typeof slotFileNames>,
): Manifest["stills"][string] {
  const spec = slotSpec(slot)!;
  const old = m.stills[slot];
  return {
    alt: old?.alt ?? altWithName(spec.alt, figure),
    ...(old?.altOrigin ? { altOrigin: old.altOrigin } : {}),
    files: names.files,
    ...(spec.png.length ? { png: names.png } : {}),
  };
}

/** A file name the manifest may have (also its address): checked before it is stored. */
const fileName = (n: string) => FILE_NAME.test(n) && !n.includes("..");

/** What `storeVersion` writes: the version, the one its kept files come from, the manifest and the new files. */
export interface VersionWrite {
  target: string;
  from: string | null;
  manifest: Manifest;
  fresh: StoredFile[];
}

/**
 * Writes `manifest` as the organisation's version `target`: the new files, then the files it still
 * names from version `from`; files of `target` it no longer names go. The manifest's file list is
 * then what is stored, and the set's limits are checked on it.
 */
export async function storeVersion(tx: Tx, tenantId: string, write: VersionWrite): Promise<Manifest> {
  const { target, from, manifest, fresh } = write;
  const named = [...namedFiles(manifest).keys()];
  if (named.some((n) => !fileName(n)))
    throw new HttpError(400, "mascot_set_invalid", "a file name of the set isn't allowed");
  for (const f of fresh) {
    await tx`insert into tenant_mascot_files (tenant_id, version, name, content_type, bytes, sha256, byte_size)
      values (${tenantId}, ${target}, ${f.name}, ${f.type}, ${f.bytes}, ${sha256(f.bytes)}, ${f.bytes.length})
      on conflict (tenant_id, version, name) do update set content_type = excluded.content_type, bytes = excluded.bytes, sha256 = excluded.sha256,
        byte_size = excluded.byte_size, updated_at = now()`;
  }
  if (from && from !== target) {
    await tx`insert into tenant_mascot_files (tenant_id, version, name, content_type, bytes, sha256, byte_size)
      select tenant_id, ${target}, name, content_type, bytes, sha256, byte_size from tenant_mascot_files
      where tenant_id = ${tenantId} and version = ${from} and name = any(${named}::text[]) and name <> all(${fresh.map((f) => f.name)}::text[])
      on conflict (tenant_id, version, name) do nothing`;
  }
  await tx`delete from tenant_mascot_files where tenant_id = ${tenantId} and version = ${target} and name <> all(${named}::text[])`;
  const rows = await tx<{ name: string; sha256: string; byteSize: number }[]>`
    select name, sha256, byte_size from tenant_mascot_files where tenant_id = ${tenantId} and version = ${target} order by name`;
  const m: Manifest = { ...manifest, files: rows.map((r) => ({ path: r.name, sha256: r.sha256, bytes: r.byteSize })) };
  const problem = manifestProblem(m);
  if (problem) throw new HttpError(400, "mascot_set_invalid", problem);
  return m;
}

/** At most two versions are kept: the live one and the draft. */
export async function dropOtherVersions(tx: Tx, tenantId: string): Promise<void> {
  await tx`delete from tenant_mascot_files f using tenant_mascot m where m.tenant_id = f.tenant_id and f.tenant_id = ${tenantId}
    and f.version is distinct from m.version and f.version is distinct from m.pending_version`;
}

/** A file's bytes sent in Base64 (a speech loop's), at most `max` bytes. */
export function decodeBase64(s: string, what: string, max: number): Buffer {
  if (!s || s.length > Math.ceil(max / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    throw speechInvalid(`${what}: the file's bytes in Base64, at most ${Math.round(max / 1024)} KB`);
  }
  return Buffer.from(s, "base64");
}
