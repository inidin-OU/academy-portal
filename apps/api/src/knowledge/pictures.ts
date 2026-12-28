// Pictures in knowledge files: redrawn, described by a model, and kept where the organisation wants them.
import { createHash } from "node:crypto";
import type Sharp from "sharp";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Pictures from knowledge sources are drawn anew before the document reader sees them (ADR 0394):
 * decoded to pixels and written as a fresh PNG. Whatever rode along in the original (metadata,
 * comments, a second file appended or hidden in its chunks: a polyglot) is gone, only the picture
 * stays. A picture the decoder refuses, or with more pixels than allowed, isn't read at all.
 *
 * Pictures in documents and picture files are then described by the organisation's model (ADR 0398):
 * the description and the text in the picture become a passage where the picture stood, so a
 * diagram's steps or a chart's message can be searched and taught like the text around it.
 */

export const PICTURE_TYPES = ["png", "jpg", "jpeg", "tif", "tiff", "webp"];

let sharp: typeof Sharp | null = null;

export async function redraw(data: Buffer, maxPixels: number): Promise<Buffer | null> {
  sharp ??= (await import("sharp")).default;
  try {
    return await sharp(data, { limitInputPixels: maxPixels, failOn: "error", animated: false, sequentialRead: true })
      .rotate()
      .png({ compressionLevel: 6 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** A redrawn picture's width and height (from its PNG header). */
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/** What a model says about a picture. `kind` "decoration" (a logo, an icon, a divider) is left out. */
export interface PictureNote {
  kind: "diagram" | "chart" | "table" | "screenshot" | "photo" | "illustration" | "decoration";
  description: string;
  /** The text the picture shows, as it stands. */
  text: string;
}

/** Describes one redrawn picture for the organisation; null when it can't (no model, no vision, budget, refusal). */
export type PictureDescriber = (tenantId: string, png: Buffer, context: string) => Promise<PictureNote | null>;

/** Smaller pictures are icons and bullets, not knowledge. */
const MIN_SIDE = 96;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** The passage a picture becomes, where it stood in the document; a kept picture (ADR 0409) is named by its id. */
export const pictureText = (note: PictureNote, kept?: string | null) =>
  `> Picture (${note.kind})${kept ? ` [picture:${kept}]` : ""}: ${oneLine(note.description)}${note.text.trim() ? `\n> Text in the picture: ${oneLine(note.text)}` : ""}`;

/** Pictures Docling embeds as data URLs (image_export_mode "embedded"). */
const EMBEDDED = /!\[[^\]\n]*\]\(data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=\r\n]+)\)/g;

/**
 * Replaces the pictures Docling embedded in a document's Markdown by what the model says about them.
 * Each different picture is described once, at most `max` of them; icons, decoration, pictures it
 * can't draw anew or describe, and those past `max` are left out, as before (ADR 0016 kept none).
 * `unread` counts the left-out ones that may hold knowledge (ADR 0511): past `max`, not drawn anew, or
 * not described; icons and decoration are no loss.
 */
export async function describeEmbedded(
  markdown: string,
  opts: {
    tenantId: string;
    context: string;
    describe: PictureDescriber;
    max: number;
    maxPixels: number;
    /** Keeps a described picture of own material (ADR 0409): its id, or null when it isn't kept. */
    keep?: ((png: Buffer, note: PictureNote, seq: number) => Promise<string | null>) | null;
    /**
     * What the earlier parts of the same document made of their pictures (a long PDF's batches, ADR
     * 0541): a picture seen there isn't described again. Filled with this part's.
     */
    seen?: Map<string, string>;
  },
): Promise<{ markdown: string; described: number; left: number; unread: number }> {
  const found = [...markdown.matchAll(EMBEDDED)];
  if (!found.length) return { markdown, described: 0, left: 0, unread: 0 };
  const notes = opts.seen ?? new Map<string, string>();
  let described = 0;
  let left = 0;
  let unread = 0;
  for (const m of found) {
    const hash = createHash("sha256").update(m[1]!).digest("hex");
    if (notes.has(hash)) continue;
    let text = "";
    const png =
      described < opts.max ? await redraw(Buffer.from(m[1]!.replace(/\s+/g, ""), "base64"), opts.maxPixels) : null;
    let lost = !png;
    if (png) {
      const { width, height } = pngSize(png);
      if (width >= MIN_SIDE && height >= MIN_SIDE) {
        const note = await opts.describe(opts.tenantId, png, opts.context);
        lost = !note;
        if (note && note.kind !== "decoration" && note.description.trim()) {
          const kept = opts.keep
            ? await opts
                .keep(png, note, described)
                .catch(
                  warnIgnored(
                    "knowledge.picture-keep",
                    "a picture of a knowledge file couldn't be kept: only its description stays",
                    null,
                  ),
                )
            : null;
          text = pictureText(note, kept);
          described++;
        }
      }
    }
    if (!text) left++;
    if (!text && lost) unread++;
    notes.set(hash, text);
  }
  const out = markdown.replace(EMBEDDED, (_all, data: string) => {
    const text = notes.get(createHash("sha256").update(data).digest("hex")) ?? "";
    return text ? `\n\n${text}\n\n` : "";
  });
  return { markdown: out, described, left, unread };
}

/** The same picture this often in one reading is a logo or part of the template, not knowledge. */
export const REPEATED_PICTURE = 3;

/**
 * Without a picture description (ADR 0529): the pictures Docling embedded are taken out of the
 * Markdown, and those that may hold knowledge are counted as not read. Icons and bullets (under 96 px
 * on a side) and a picture that comes back again and again (a logo on every slide, a template's
 * background) are no loss: a document with only those isn't read in part. A picture whose size can't
 * be read is counted. Only the header is read for the size; nothing is decoded or kept.
 */
export async function countEmbedded(
  markdown: string,
  maxPixels: number,
): Promise<{ markdown: string; unread: number }> {
  const found = [...markdown.matchAll(EMBEDDED)];
  if (!found.length) return { markdown, unread: 0 };
  const seen = new Map<string, { data: string; times: number }>();
  for (const m of found) {
    const hash = createHash("sha256").update(m[1]!).digest("hex");
    const one = seen.get(hash);
    if (one) one.times++;
    else seen.set(hash, { data: m[1]!, times: 1 });
  }
  let unread = 0;
  for (const { data, times } of seen.values()) {
    if (times >= REPEATED_PICTURE) continue;
    const size = await pictureSize(Buffer.from(data.replace(/\s+/g, ""), "base64"), maxPixels);
    if (size && (size.width < MIN_SIDE || size.height < MIN_SIDE)) continue;
    unread++;
  }
  return { markdown: markdown.replace(EMBEDDED, ""), unread };
}

/** A picture's width and height from its header, or null when it isn't one the decoder knows. */
async function pictureSize(data: Buffer, maxPixels: number): Promise<{ width: number; height: number } | null> {
  sharp ??= (await import("sharp")).default;
  try {
    const { width, height } = await sharp(data, { limitInputPixels: maxPixels, failOn: "error" }).metadata();
    return width && height ? { width, height } : null;
  } catch {
    return null;
  }
}
