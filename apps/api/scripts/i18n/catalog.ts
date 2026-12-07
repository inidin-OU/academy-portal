/**
 * The web app's text catalogs as the translation tools see them: where a namespace lives, how a language's
 * files are written (also for a namespace English keeps as a folder of parts), and the lock and overrides files.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LANGUAGES } from "@academy/contracts";

/** The web app's catalogs (ADR 0236): `messages/<locale>/<file>.ts`, one namespace per file, joined in `index.ts`. */
export const MESSAGES = join(dirname(fileURLToPath(import.meta.url)), "../../../web/src/lib/i18n/messages");
export const TRANSLATION = join(MESSAGES, "../translation");

export type Tree = { [key: string]: string | Tree };

/** The namespaces as the English index names them: the key in the catalog and its file. */
export function namespaces(): { key: string; file: string }[] {
  const index = readFileSync(join(MESSAGES, "en/index.ts"), "utf8");
  return [...index.matchAll(/^import (\w+) from "\.\/([\w-]+)";$/gm)].map((m) => ({ key: m[1]!, file: m[2]! }));
}

/**
 * Where a language keeps a catalog: `<file>.ts`, or the folder `<file>/` whose index.ts puts its parts together
 * (a namespace too large for one file, ADR 0240). The single file comes first, as it does for an import of `./<file>`.
 */
function sourceOf(locale: string, file: string): string | null {
  const single = join(MESSAGES, locale, `${file}.ts`);
  if (existsSync(single)) return single;
  const index = join(MESSAGES, locale, file, "index.ts");
  return existsSync(index) ? index : null;
}

/** A language's catalog for a namespace (or a part of one, `admin/people`), or null when it has none. */
export async function load(locale: string, file: string): Promise<Tree | null> {
  const path = sourceOf(locale, file);
  if (!path) return null;
  return ((await import(pathToFileURL(path).href)) as { default: Tree }).default;
}

export function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === "string") out.set(`${prefix}${k}`, v);
    else for (const [kk, vv] of flatten(v, `${prefix}${k}.`)) out.set(kk, vv);
  }
  return out;
}

/** The English tree with every text replaced by `text(path)`, in the English order. */
export function rebuild(english: Tree, text: (path: string) => string, prefix = ""): Tree {
  return Object.fromEntries(
    Object.entries(english).map(([k, v]) => [
      k,
      typeof v === "string" ? text(`${prefix}${k}`) : rebuild(v, text, `${prefix}${k}.`),
    ]),
  );
}

/**
 * The lint directives an English catalog starts with (`/* oxlint-disable … *\/` lines), which its
 * languages need as well: the same keys trip the same rules (`then` in admin.ts).
 */
export function leadingDirectives(english: string): string {
  return /^(?:\/\*\s*(?:oxlint|eslint)-disable[^\n]*?\*\/[ \t]*\r?\n)+/.exec(english)?.[0].replace(/\r\n/g, "\n") ?? "";
}

/** A language's namespace file the way the hand-written catalogs look, marked as made by the run. */
export function catalogSource(locale: string, file: string, tree: Tree, directives = ""): string {
  const body = JSON.stringify(tree, null, 2);
  // A part in a folder (`admin/people`) sits deeper: its imports climb one folder more per level.
  const up = "../".repeat(file.split("/").length);
  return (
    directives +
    madeBy(locale) +
    `import type en from "${up}en/${file}";\nimport type { Widen } from "${up}../types";\n\nexport default ${body} satisfies Widen<typeof en>;\n`
  );
}

/** The first line of every file the run writes. */
const madeBy = (locale: string) =>
  `// Made by \`pnpm i18n:translate\` (ADR 0240): change the English text, or overrides/${locale}.json, not this file.\n`;

/** One entry of a folder's index.ts: a part spread into the namespace (`...people`), or a key with a part as its value. */
export interface Part {
  /** The name the index imports the part as; for a key, the key itself. */
  name: string;
  /** The part's file or folder in the folder (`people` for `./people`). */
  from: string;
  /** Whether its keys are spread into the namespace rather than set under `name`. */
  spread: boolean;
}

/** Whether English keeps a namespace (or a part) as a folder of parts rather than one file. */
export function isFolder(file: string): boolean {
  return !existsSync(join(MESSAGES, "en", `${file}.ts`)) && existsSync(join(MESSAGES, "en", file, "index.ts"));
}

/**
 * The parts of an English folder in the order its index.ts puts them together: `import x from "./x";` lines and
 * one `export default { ...x, y, ... }`. That order is the key order every language keeps.
 */
export function partsOf(file: string): Part[] {
  const index = readFileSync(join(MESSAGES, "en", file, "index.ts"), "utf8");
  const imports = new Map([...index.matchAll(/^import (\w+) from "\.\/([\w-]+)";$/gm)].map((m) => [m[1]!, m[2]!]));
  const body = /^export default \{([^}]*)\}/m.exec(index)?.[1];
  if (body === undefined) throw new Error(`${file}/index.ts: no \`export default { … }\` of its parts`);
  return body
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const spread = entry.startsWith("...");
      const name = spread ? entry.slice(3) : entry;
      const from = imports.get(name);
      if (!from) throw new Error(`${file}/index.ts: "${entry}" is not one of its imports`);
      return { name, from, spread };
    });
}

/** Every file below a folder, as sorted paths relative to it; none when there is no such folder. */
export function filesIn(dir: string, prefix = ""): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((d) => (d.isDirectory() ? filesIn(join(dir, d.name), `${prefix}${d.name}/`) : [`${prefix}${d.name}`]))
    .sort();
}

/**
 * Whether a language keeps a namespace in the shape English has: a single file and no folder of that name, or
 * the same folder with the same part files and no single file. The run rewrites a namespace whose shape differs
 * even when no text changed, so a part English adds, moves or removes reaches every language.
 */
export function sameLayout(locale: string, file: string): boolean {
  const own = join(MESSAGES, locale);
  if (!isFolder(file)) return existsSync(join(own, `${file}.ts`)) && !filesIn(join(own, file)).length;
  const parts = filesIn(join(own, file)).join();
  return !existsSync(join(own, `${file}.ts`)) && parts === filesIn(join(MESSAGES, "en", file)).join();
}

/** Removes a language's files in a namespace's folder that English does not have (all of them for a single file). */
function removeStale(locale: string, file: string): void {
  const wanted = new Set(isFolder(file) ? filesIn(join(MESSAGES, "en", file)) : []);
  for (const stale of filesIn(join(MESSAGES, locale, file)).filter((f) => !wanted.has(f)))
    rmSync(join(MESSAGES, locale, file, stale));
}

/**
 * Writes a language's catalog for a namespace in the shape English has: one file, or the same folder with the
 * same parts and an index.ts like the English one. What is left from an earlier shape goes: the single file from
 * before the namespace became a folder (an import of `./<file>` would take it instead of the folder), and parts
 * English no longer has.
 */
export async function write(locale: string, file: string, tree: Tree): Promise<void> {
  removeStale(locale, file);
  if (!isFolder(file)) return writeFile(locale, file, tree);
  rmSync(join(MESSAGES, locale, `${file}.ts`), { force: true });
  for (const part of partsOf(file)) {
    const path = `${file}/${part.from}`;
    const keys = part.spread ? Object.keys((await load("en", path)) ?? {}) : [];
    const subtree = part.spread
      ? Object.fromEntries(keys.filter((k) => k in tree).map((k) => [k, tree[k]!]))
      : (tree[part.name] as Tree);
    await write(locale, path, subtree);
  }
  const english = readFileSync(join(MESSAGES, "en", file, "index.ts"), "utf8").replace(/\r\n/g, "\n");
  writeFileSync(join(MESSAGES, locale, file, "index.ts"), madeBy(locale) + english.slice(english.search(/^import /m)));
}

/** Writes a catalog file, keeping the English file's lint directives on top. */
function writeFile(locale: string, file: string, tree: Tree): void {
  const path = join(MESSAGES, locale, `${file}.ts`);
  mkdirSync(dirname(path), { recursive: true });
  const english = join(MESSAGES, "en", `${file}.ts`);
  const directives = existsSync(english) ? leadingDirectives(readFileSync(english, "utf8")) : "";
  writeFileSync(path, catalogSource(locale, file, tree, directives));
}

/**
 * The language's index: its own file for a namespace it has, English for the others (the platform
 * area always, ADR 0236). A new language starts from the English index.
 */
export function writeIndex(locale: string, own: (file: string) => boolean): void {
  const english = readFileSync(join(MESSAGES, "en/index.ts"), "utf8");
  const index = english.replace(/^import (\w+) from "\.\/([\w-]+)";$/gm, (_, key: string, file: string) =>
    own(file) ? `import ${key} from "./${file}";` : `import ${key} from "../en/${file}";`,
  );
  writeFileSync(join(MESSAGES, locale, "index.ts"), index);
}

/** Whether a language's index takes a namespace from its own file. */
export function hasOwn(locale: string, file: string): boolean {
  const path = join(MESSAGES, locale, "index.ts");
  return existsSync(path) && new RegExp(`from "\\./${file}";`).test(readFileSync(path, "utf8"));
}

export function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : fallback;
}

/**
 * Writes a JSON file. The run rewrites the 3 MB lock after every namespace, and on Windows a virus scanner still
 * reading the last version makes an open fail now and then (`UNKNOWN`, `EBUSY`, `EPERM`): such a write is tried
 * again a few times, a little later each time, before the run gives up.
 */
export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const text = `${JSON.stringify(value, null, 2)}\n`;
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(path, text);
      return;
    } catch (err) {
      const busy = ["UNKNOWN", "EBUSY", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "");
      if (!busy || attempt === 8) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * attempt);
    }
  }
}

/** The hash of an English text that the lock and the overrides keep (`source`): sha256, its first 16 hex digits. */
export const englishHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

export type Lock = Record<string, Record<string, string>>;
export type Overrides = Record<string, { text: string; source: string; why?: string }>;

/** The object with its keys in code-unit order (no locale rules: the same order on every machine). */
export function byKey<T>(entries: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((k) => [k, entries[k]!]),
  );
}

/**
 * Writes lock.json sorted: languages and keys in code-unit order (ADR 0560). A new entry then lands at its
 * place among the others, not at the end of its language's block where every other change adds too, so two
 * branches that add texts merge without a conflict unless their keys stand side by side.
 */
export function writeLock(path: string, lock: Lock): void {
  writeJson(
    path,
    Object.fromEntries(
      Object.keys(lock)
        .sort()
        .map((locale) => [locale, byKey(lock[locale]!)]),
    ),
  );
}

/** Writes a language's overrides sorted by key, for the same reason as the lock (ADR 0560). */
export function writeOverrides(path: string, overrides: Overrides): void {
  writeJson(path, byKey(overrides));
}

/** Whether the keys are in the order writeLock and writeOverrides write them. */
export function isSorted(entries: Record<string, unknown>): boolean {
  const keys = Object.keys(entries);
  return keys.every((k, i) => i === 0 || keys[i - 1]! < k);
}

/** Fields that say which language a catalog is: set, not translated (and never in the lock). */
export function fixedTexts(file: string, locale: string): Map<string, string> {
  if (file !== "marketing") return new Map();
  const info = LANGUAGES[locale as keyof typeof LANGUAGES];
  return new Map([
    ["languageTag", locale],
    ["languageName", info.native],
    ["openGraphLocale", info.tag.replace("-", "_")],
  ]);
}

/**
 * The lock entries a language lacks: for each text it has in its own file (`own`, key → its text) that the lock
 * doesn't name, the hash of the English now (`english`, key → English text). The translation run takes such a
 * text over in the same way ("adopted", ADR 0240); before ADR 0560 the entries were written by hand.
 */
export function lockGaps(
  locked: Record<string, string>,
  english: Map<string, string>,
  own: Map<string, string>,
): Record<string, string> {
  const gaps: Record<string, string> = {};
  for (const [key, text] of english) if (own.has(key) && locked[key] === undefined) gaps[key] = englishHash(text);
  return gaps;
}
