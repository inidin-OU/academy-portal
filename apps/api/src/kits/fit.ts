import { KitBlockBody, LAB_FILE_NAME } from "@academy/contracts";

/**
 * What a model wrote, made to fit the stored block: file names the lab takes, and texts within their
 * limits. A text over its limit is no longer cut without a word: the factory sends it back once to be
 * written shorter (ADR 0505), and only what is still too long after that is cut, with a note.
 */

/**
 * A file name a model wrote, made one the lab takes (LAB_FILE_NAME): up to three folders, each part
 * letters, digits, `_ . -`, not starting with a dash, and with a dot only as a configuration file has
 * it (`.gitignore`, `.vscode/`, ADR 0505: the dot used to go, and a review found the names wrong every
 * round). A name like "Mein Programm.cob" or "../data/in put.txt" used to throw the whole block or
 * repair away, and the next try paid again (COBOL 5.2). A name already right stays as it is.
 */
export function fileName(name: string): string {
  const part = (s: string) => {
    const bare = s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9_.-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^[.-]+/, "")
      .slice(0, 64);
    // A dot it had stays where the lab takes it (not on its own folders such as .git).
    return /^\.[A-Za-z0-9_]/.test(s) && LAB_FILE_NAME.test(`.${bare}`) ? `.${bare}` : bare;
  };
  const parts = name.replace(/\\/g, "/").split("/").map(part).filter(Boolean);
  const kept = parts.slice(-4);
  const joined = kept.join("/");
  return (joined.length > 99 ? kept.at(-1)! : joined) || "file";
}

/**
 * A text a model wrote too long, cut at a word to fit. A text over its limit used to throw the
 * whole block away, and the next attempt wrote the same again (seen on every block of a topic).
 */
export function clip(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

/** A text or list that was over its limit: where (by the items' keys), how long, and the limit. */
export interface Cut {
  part: string;
  where: string;
  length: number;
  max: number;
  unit: "characters" | "items";
}

/** Where in the block a path points, by item keys where they have one ("exercises setup task"). */
function placeOf(raw: unknown, path: readonly PropertyKey[]): string {
  const words: string[] = [];
  let at = raw as Record<PropertyKey, unknown> | undefined;
  for (const k of path) {
    const next = at?.[k] as Record<PropertyKey, unknown> | undefined;
    words.push(typeof k === "number" ? String(next?.key ?? k + 1) : String(k));
    at = next;
  }
  return words.join(" ");
}

/**
 * The block as stored, with every text and list a model wrote over its limit cut to fit, and the list
 * of what was cut. Throws only when something else doesn't fit (the job tries again).
 */
export function fittedCuts(raw: unknown): { body: KitBlockBody; cuts: Cut[] } {
  const cuts: Cut[] = [];
  let parsed = KitBlockBody.safeParse(raw);
  for (let round = 0; !parsed.success && round < 3; round++) {
    const over = parsed.error.issues.filter(
      (i) => i.code === "too_big" && (i.origin === "string" || i.origin === "array"),
    );
    if (!over.length) break;
    for (const issue of over) {
      const at = issue.path
        .slice(0, -1)
        .reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown> | undefined)?.[k as PropertyKey], raw) as
        Record<PropertyKey, unknown> | undefined;
      const key = issue.path.at(-1) as PropertyKey;
      const value = at?.[key];
      const max = Number((issue as { maximum: number | bigint }).maximum);
      if (typeof value !== "string" && !Array.isArray(value)) continue;
      const unit = typeof value === "string" ? "characters" : "items";
      cuts.push({ part: String(issue.path[0]), where: placeOf(raw, issue.path), length: value.length, max, unit });
      at![key] = typeof value === "string" ? clip(value, max) : value.slice(0, max);
    }
    parsed = KitBlockBody.safeParse(raw);
  }
  if (!parsed.success) throw parsed.error;
  return { body: parsed.data, cuts };
}

/** The block as stored, cut to fit (see fittedCuts). */
export const fitted = (raw: unknown): KitBlockBody => fittedCuts(raw).body;

/** The cuts as lines for a prompt or a note. */
export const cutsText = (cuts: readonly Cut[]): string =>
  cuts
    .map((c) => `- ${c.where}: ${c.length.toLocaleString("en")} ${c.unit}, at most ${c.max.toLocaleString("en")}`)
    .join("\n");

/** What the writer is told when parts came back over their limits. */
export const SHORTEN =
  "Some parts you gave are longer than the platform keeps: everything past the limit would be cut off mid-sentence. Give back these parts again, each whole, within its limit: keep every step, test, fact and file, and say it more briefly. Leave out every part that isn't listed.";

/** A key as the block's lists use it: lower case, digits and hyphens. */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "item";

/** Keys a list can use: slugs, each once. */
export function keyed<T extends { key: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    let key = slug(item.key);
    for (let n = 2; seen.has(key); n++) key = `${slug(item.key).slice(0, 56)}-${n}`;
    seen.add(key);
    return { ...item, key };
  });
}
