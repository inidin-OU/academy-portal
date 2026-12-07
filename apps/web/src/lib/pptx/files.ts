/**
 * What an import hands to the server: pictures in a form it takes, media with their file types, and
 * the finished deck without the items it would refuse.
 */
import { CanvasDeck, type CanvasDeck as Deck } from "@academy/contracts";

/** Pictures larger than this are made smaller before upload (the deck takes up to 10 MB each). */
const PICTURE_BYTES = 9 * 1024 * 1024;
const PICTURE_SIDE = 3200;

/** Pictures the server takes as they are; others the browser can draw are turned into PNG. */
export async function asUploadable(bytes: Uint8Array, name: string): Promise<Blob | null> {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const known: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  const copy = new Uint8Array(bytes);
  if (known[ext] && copy.length <= PICTURE_BYTES) return new Blob([copy], { type: known[ext] });
  try {
    // Other formats (GIF, BMP, TIFF where the browser reads it) and large pictures: drawn again, at
    // most PICTURE_SIDE wide or high; WebP keeps transparency and stays small.
    const bitmap = await createImageBitmap(new Blob([copy]));
    const k = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, copy.length > PICTURE_BYTES ? "image/webp" : "image/png", 0.85),
    );
    return blob && blob.size <= PICTURE_BYTES
      ? blob
      : await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  } catch {
    return null; // EMF/WMF and other vector formats the browser can't draw.
  }
}

/**
 * The deck as the server takes it: items it would refuse are left out (with what lies on a slide
 * left out, and links to it), so one odd shape does not stop the whole import. Returns how many
 * items were left out.
 */
export function repairDeck(deck: Deck): { deck: Deck; skipped: number } {
  let next = deck;
  let skipped = 0;
  for (let round = 0; round < 5; round++) {
    const result = CanvasDeck.safeParse(next);
    if (result.success) return { deck: result.data, skipped };
    const bad = new Set(
      result.error.issues
        .flatMap((i) => (i.path[0] === "items" && typeof i.path[1] === "number" ? [next.items[i.path[1]]?.id] : []))
        .filter((id): id is string => !!id),
    );
    if (!bad.size) break;
    const gone = new Set(bad);
    // What lay on a slide that is left out goes with it.
    for (const i of next.items) if (i.parent && gone.has(i.parent)) gone.add(i.id);
    skipped += gone.size;
    next = {
      ...next,
      items: next.items
        .filter((i) => !gone.has(i.id))
        .map((i) => (i.link && gone.has(i.link) ? { ...i, link: undefined } : i))
        .filter((i) => i.type !== "shape" || ((!i.from || !gone.has(i.from)) && (!i.to || !gone.has(i.to)))),
      path: next.path.filter((id) => !gone.has(id)),
    };
  }
  return { deck: next, skipped };
}

/** File types of media PowerPoint embeds, by extension. */
export const MEDIA_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  wmv: "video/x-ms-wmv",
  avi: "video/x-msvideo",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  wma: "audio/x-ms-wma",
};
