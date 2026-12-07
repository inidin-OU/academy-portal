// Kept in step with the console's copy (Academy-admin: apps/web/src/lib/mascot.ts): an organisation's
// folder of pictures (ADR 0370) is read like the operator's.

/**
 * A folder of mascot pictures named by their slots (ADR 0365, 0370): which file goes into which
 * slot, which folders are speech loops, and what is skipped. Pictures are `<slot>.<png|webp|jpg|jpeg>`
 * at the top of the folder; a speech loop is a folder `speech.<variant>/` with its WebM, its sprite
 * (a `.webp`) and its `timing.json`.
 */

export interface FolderFile {
  name: string;
  webkitRelativePath?: string;
}

export interface FolderPlan<F extends FolderFile> {
  pictures: { slot: string; file: F }[];
  speech: { variant: string; webm: F; sprite: F; timing: F }[];
  skipped: { path: string; reason: "unknown" | "twice" | "speech" | "folder" }[];
}

const PICTURE = /^(.+)\.(png|webp|jpe?g)$/i;

/** The parts of a file's path below the chosen folder. */
function below(f: FolderFile): string[] {
  const parts = (f.webkitRelativePath || f.name).split("/").filter(Boolean);
  return parts.length > 1 ? parts.slice(1) : parts;
}

export function planFolder<F extends FolderFile>(
  files: F[],
  slots: readonly string[],
  variants: readonly string[],
): FolderPlan<F> {
  const known = new Set(slots);
  const plan: FolderPlan<F> = { pictures: [], speech: [], skipped: [] };
  const taken = new Set<string>();
  const folders = new Map<string, F[]>();
  for (const f of files) {
    const parts = below(f);
    const name = parts.at(-1)!;
    // Hidden files the system leaves in a folder (.DS_Store, desktop.ini) are no one's.
    if (name.startsWith(".") || name.toLowerCase() === "desktop.ini" || name.toLowerCase() === "thumbs.db") continue;
    if (parts.length > 1) {
      const list = folders.get(parts[0]!) ?? [];
      list.push(f);
      folders.set(parts[0]!, list);
      continue;
    }
    const m = PICTURE.exec(name);
    const slot = m?.[1];
    if (!slot || !known.has(slot)) plan.skipped.push({ path: name, reason: "unknown" });
    else if (taken.has(slot)) plan.skipped.push({ path: name, reason: "twice" });
    else {
      taken.add(slot);
      plan.pictures.push({ slot, file: f });
    }
  }
  for (const [folder, list] of folders) {
    const variant = /^speech\.([a-z0-9-]+)$/.exec(folder)?.[1];
    if (!variant || !variants.includes(variant)) {
      plan.skipped.push({ path: `${folder}/`, reason: "folder" });
      continue;
    }
    // Only the folder's own files count; frames in a subfolder are not used.
    const own = list.filter((f) => below(f).length === 2);
    const pick = (test: (n: string) => boolean) => {
      const found = own.filter((f) => test(f.name.toLowerCase()));
      return found.length === 1 ? found[0] : undefined;
    };
    const webm = pick((n) => n.endsWith(".webm"));
    const sprite = pick((n) => n.endsWith(".sprite.webp")) ?? pick((n) => n.endsWith(".webp"));
    const timing = pick((n) => n === "timing.json");
    if (webm && sprite && timing) plan.speech.push({ variant, webm, sprite, timing });
    else plan.skipped.push({ path: `${folder}/`, reason: "speech" });
  }
  return plan;
}

/** A file's bytes in Base64, for the speech loop's request. */
export async function base64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
