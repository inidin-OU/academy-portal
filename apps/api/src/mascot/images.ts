// Kept in step with the console's copy (Academy-admin: apps/api/src/mascot-images.ts): the same
// limits and re-encoding for the pictures an organisation uploads (ADR 0370). One difference: the
// decoder is loaded on the first picture, so the API doesn't load it at start.

import type Sharp from "sharp";
import type { SlotSpec } from "./slots.js";

/**
 * The mascot's pictures, made on the server (the portal's ADR 0365): whatever the operator uploads is
 * decoded and encoded anew, so no uploaded byte is ever served as it came. Only PNG, WebP and JPEG
 * come in, recognised by their first bytes (never SVG or other markup); the decoder refuses more
 * pixels than a 4096 × 4096 picture has, and nothing of the input's metadata goes out.
 */

export const INPUT = {
  /** An uploaded picture, before it is made into the slot's files. */
  bytes: 15 * 1024 * 1024,
  /** Edge of an uploaded picture in pixels. */
  pixels: 4096,
} as const;

export type PictureType = "png" | "webp" | "jpeg";

/** A picture's type by its first bytes; null for anything else. */
export function pictureType(b: Buffer): PictureType | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "png";
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  return null;
}

export class PictureError extends Error {}

let sharp: typeof Sharp | null = null;
/** The decoder, loaded once; no cache of decoded pictures between requests: each upload is used once. */
async function loadSharp(): Promise<void> {
  if (sharp) return;
  const lib = (await import("sharp")).default;
  lib.cache(false);
  sharp = lib;
}

type Pipeline = ReturnType<typeof Sharp>;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const decode = (b: Buffer) =>
  sharp!(b, { limitInputPixels: INPUT.pixels * INPUT.pixels, failOn: "error", animated: false, sequentialRead: true });

/** Checks an uploaded picture: its type by its bytes, the decoder's own reading of it, and its size. */
export async function checkPicture(
  b: Buffer,
  maxEdge: number = INPUT.pixels,
): Promise<{ type: PictureType; width: number; height: number }> {
  if (/^\s*</.test(b.subarray(0, 64).toString("utf8")))
    throw new PictureError("SVG and other markup are never accepted");
  await loadSharp();
  if (b.length > INPUT.bytes) throw new PictureError(`larger than ${INPUT.bytes / 1024 / 1024} MB`);
  const type = pictureType(b);
  if (!type) throw new PictureError("not a PNG, WebP or JPEG picture");
  let meta: Awaited<ReturnType<Pipeline["metadata"]>>;
  try {
    meta = await decode(b).metadata();
  } catch {
    throw new PictureError("the picture can't be read");
  }
  if (meta.format !== type) throw new PictureError("the picture's content isn't what its first bytes say");
  const { width = 0, height = 0 } = meta;
  if (width < 1 || height < 1 || width > maxEdge || height > maxEdge)
    throw new PictureError(`larger than ${maxEdge} × ${maxEdge} pixels`);
  return { type, width, height };
}

/** WebP with alpha, at a quality that fits `limit`; refused when even the lowest doesn't. */
async function webp(pipeline: () => Pipeline, limit: number): Promise<Buffer> {
  for (const quality of [88, 80, 70]) {
    const out = await pipeline().webp({ quality, alphaQuality: 100, effort: 5 }).toBuffer();
    if (out.length <= limit) return out;
  }
  throw new PictureError(`stays larger than ${limit / 1024} KB as WebP`);
}

/** Decoding errors that only show while encoding (a cut-off file, too many pixels) are the picture's. */
async function asPictureError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof PictureError) throw err;
    throw new PictureError("the picture can't be read");
  }
}

export interface MadeFile {
  name: string;
  type: "image/webp" | "image/png";
  bytes: Buffer;
}

/**
 * A slot's files from one picture: WebP with alpha at each of the slot's sizes, the picture fitted
 * whole (`contain`) into the slot's share of a transparent square and centred; PNG copies for mails
 * at 100 %. Turned upright first when the picture says so (JPEG from a phone).
 */
export async function slotFiles(
  spec: SlotSpec,
  input: Buffer,
  names: { files: Record<string, string>; png: Record<string, string> },
  limit: number,
): Promise<MadeFile[]> {
  await checkPicture(input);
  return asPictureError(async () => {
    const out: MadeFile[] = [];
    for (const size of spec.sizes) {
      const inner = Math.max(1, Math.round(size * spec.scale));
      const before = Math.floor((size - inner) / 2);
      const after = size - inner - before;
      const bytes = await webp(
        () =>
          decode(input)
            .rotate()
            .ensureAlpha()
            .resize(inner, inner, { fit: "contain", background: TRANSPARENT, kernel: "lanczos3" })
            .extend({ top: before, bottom: after, left: before, right: after, background: TRANSPARENT }),
        limit,
      );
      out.push({ name: names.files[String(size)]!, type: "image/webp", bytes });
    }
    for (const size of spec.png) {
      const bytes = await decode(input)
        .rotate()
        .ensureAlpha()
        .resize(size, size, { fit: "contain", background: TRANSPARENT, kernel: "lanczos3" })
        .png({ compressionLevel: 9 })
        .toBuffer();
      if (bytes.length > limit) throw new PictureError(`stays larger than ${limit / 1024} KB as PNG`);
      out.push({ name: names.png[String(size)]!, type: "image/png", bytes });
    }
    return out;
  });
}

/**
 * A picture of a set encoded anew at its own size and in its own format (WebP with alpha or PNG),
 * without the input's metadata. `maxEdge`: the pixels a set's file may have.
 */
export async function reencode(
  input: Buffer,
  as: "webp" | "png",
  limit: number,
  maxEdge: number,
): Promise<{ bytes: Buffer; width: number; height: number }> {
  const { width, height } = await checkPicture(input, maxEdge);
  const bytes = await asPictureError(async () => {
    if (as === "webp") return webp(() => decode(input).ensureAlpha(), limit);
    const b = await decode(input).ensureAlpha().png({ compressionLevel: 9 }).toBuffer();
    if (b.length > limit) throw new PictureError(`stays larger than ${limit / 1024} KB as PNG`);
    return b;
  });
  return { bytes, width, height };
}
