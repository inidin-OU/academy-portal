/**
 * Puts translation/lock.json and the overrides in order (ADR 0560): sorted, and with a lock entry for every
 * text a language already has.
 *
 *   pnpm i18n:lock [--keys <key>,<key>…] [--check]
 *
 * - Sorts lock.json and overrides/<locale>.json (languages and keys in code-unit order), as the translation
 *   run and pnpm i18n:prune write them.
 * - A text a language has in its own file but the lock doesn't name gets the hash of its English now: what the
 *   translation run does with such a text (ADR 0240, "adopted"), and what was written by hand before.
 * - --keys: these keys (`<namespace>.<path>`) get the hash of their English now, in every language that has
 *   its own text for them: after an English text changed and its translations were written by hand.
 * - --check changes nothing; it fails when a file is out of order or a text has no entry.
 *
 * After a conflict in lock.json when main is merged in: take main's file, then run this (CONTRIBUTING.md).
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  englishHash,
  fixedTexts,
  flatten,
  hasOwn,
  isSorted,
  load,
  lockGaps,
  MESSAGES,
  namespaces,
  readJson,
  TRANSLATION,
  writeLock,
  writeOverrides,
  type Lock,
  type Overrides,
} from "./catalog.js";

const args = process.argv.slice(2);
const check = args.includes("--check");
const keysAt = args.indexOf("--keys");
const renew = keysAt >= 0 ? (args[keysAt + 1] ?? "").split(",").filter(Boolean) : [];
if (keysAt >= 0 && !renew.length) throw new Error("--keys: one or more keys, e.g. --keys nav.home,admin.title");

/** The languages with catalogs of their own: those the lock names and those with an index next to English. */
function locales(lock: Lock): string[] {
  const withIndex = readdirSync(MESSAGES, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "en" && existsSync(join(MESSAGES, d.name, "index.ts")))
    .map((d) => d.name);
  return [...new Set([...Object.keys(lock), ...withIndex])].sort();
}

async function main() {
  const config = readJson<{ englishOnly: string[] }>(join(TRANSLATION, "config.json"), { englishOnly: [] });
  const lockPath = join(TRANSLATION, "lock.json");
  const lock = readJson<Lock>(lockPath, {});
  let problems = 0;

  const english = await englishByFile(config.englishOnly);
  const allEnglish = new Map([...english.values()].flatMap((m) => [...m]));
  const unknown = renew.filter((k) => !allEnglish.has(k));
  if (unknown.length) throw new Error(`--keys: English has no text ${unknown.join(", ")}`);

  const sorted = Object.keys(lock).every((l) => isSorted(lock[l]!)) && isSorted(lock);
  if (!sorted) {
    problems++;
    console.log("lock.json is not sorted");
  }

  for (const locale of locales(lock)) problems += await fillLanguage(locale, english, (lock[locale] ??= {}));
  if (!check) writeLock(lockPath, lock);
  problems += sortOverrides();

  if (!problems) console.log("lock and overrides are in order");
  else if (check) {
    console.error("pnpm i18n:lock puts them in order");
    process.exitCode = 1;
  } else console.log("lock and overrides put in order");
}

/** English as the lock names it (`<namespace>.<path>`), per namespace file; the English-only ones left out. */
async function englishByFile(englishOnly: string[]): Promise<Map<string, Map<string, string>>> {
  const english = new Map<string, Map<string, string>>();
  for (const ns of namespaces()) {
    if (englishOnly.includes(ns.file)) continue;
    const tree = await load("en", ns.file);
    if (!tree) continue;
    english.set(ns.file, new Map([...flatten(tree)].map(([p, t]) => [`${ns.key}.${p}`, t])));
  }
  return english;
}

/**
 * A language's lock entries: one added for each text it has without one, and --keys renewed. Returns 1 when
 * entries were missing (a problem for --check), else 0.
 */
async function fillLanguage(
  locale: string,
  english: Map<string, Map<string, string>>,
  locked: Record<string, string>,
): Promise<number> {
  let added = 0;
  let renewed = 0;
  for (const ns of namespaces()) {
    const texts = english.get(ns.file);
    if (!texts || !hasOwn(locale, ns.file)) continue;
    const fixed = fixedTexts(ns.file, locale);
    const tree = await load(locale, ns.file);
    const own = new Map(
      [...flatten(tree ?? {})]
        .filter(([p]) => !fixed.has(p))
        .map(([p, t]) => [`${ns.key}.${p}`, t] as [string, string]),
    );
    const gaps = lockGaps(locked, texts, own);
    added += Object.keys(gaps).length;
    Object.assign(locked, gaps);
    renewed += renewKeys(locked, texts, own);
  }
  if (added)
    console.log(`lock ${locale}: ${added} texts without an entry${check ? "" : ", added with their English now"}`);
  if (renewed) console.log(`lock ${locale}: ${renewed} entries renewed (--keys)`);
  return added ? 1 : 0;
}

/** Sets the --keys a language has its own text for to the hash of their English now; how many changed. */
function renewKeys(locked: Record<string, string>, texts: Map<string, string>, own: Map<string, string>): number {
  let renewed = 0;
  for (const key of renew) {
    if (!own.has(key) || !texts.has(key)) continue;
    const now = englishHash(texts.get(key)!);
    if (locked[key] !== now) renewed++;
    locked[key] = now;
  }
  return renewed;
}

/** Sorts each language's overrides file that is out of order (only reports it with --check); how many were. */
function sortOverrides(): number {
  let problems = 0;
  const dir = join(TRANSLATION, "overrides");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const path = join(dir, file);
    const overrides = readJson<Overrides>(path, {});
    if (isSorted(overrides)) continue;
    problems++;
    console.log(`overrides ${file} is not sorted`);
    if (!check) writeOverrides(path, overrides);
  }
  return problems;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
