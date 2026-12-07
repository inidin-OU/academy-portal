import type { Readable } from "node:stream";
import { HttpError } from "../errors.js";
import { TooLargeError } from "./store.js";

/** Image types users may upload, recognised by their first bytes (never by what the client claims). */
export const IMAGE_TYPES = [
  { ext: "jpg", type: "image/jpeg", test: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    ext: "png",
    type: "image/png",
    test: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    ext: "webp",
    type: "image/webp",
    test: (b: Buffer) =>
      b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
] as const;
export type ImageExt = (typeof IMAGE_TYPES)[number]["ext"];

export const imageTypeOf = (bytes: Buffer) => IMAGE_TYPES.find((t) => t.test(bytes));
export const contentTypeOf = (ext: ImageExt) => IMAGE_TYPES.find((t) => t.ext === ext)!.type;

/**
 * Reads a request body into memory, throwing TooLargeError past `max` bytes. A body that isn't the
 * file's bytes (JSON or a form, parsed by Fastify) is the wrong media type: 415, not an error of ours.
 */
export async function readAll(body: Readable, max: number): Promise<Buffer> {
  if (typeof (body as Partial<AsyncIterable<Buffer>> | null | undefined)?.[Symbol.asyncIterator] !== "function") {
    throw new HttpError(415, "unsupported_media_type", "send the file itself as the request body");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new TooLargeError(max);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
