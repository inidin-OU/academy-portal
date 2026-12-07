/**
 * What a translation run would still change for a language (ADR 0240), without a key and without the network: the
 * texts it would send to DeepL, the overrides written for an earlier English, and the valid overrides whose text the
 * language's catalog doesn't have yet. test/i18n-open-texts.test.ts wants all three empty for every language. (A run
 * may still rewrite a catalog's layout or its fixed marketing fields; those change no text a person reads.)
 */
import { join } from "node:path";
import { englishHash, fixedTexts, flatten, hasOwn, load, namespaces, readJson, TRANSLATION } from "./catalog.js";

/** An override as overrides/<locale>.json holds it: the text and the hash of the English it was written for. */
type Override = { text: string; source: string; why?: string };

/** What is left to do for one language, as `<namespace>.<path>` keys. */
export interface OpenTexts {
  /** New texts, or texts whose English changed since the lock, without an override for the English as it is. */
  open: string[];
  /** Overrides written for an earlier English: the run skips them. */
  stale: string[];
  /** Overrides written for the English as it is whose text the catalog doesn't have: the run would write them. */
  differs: string[];
}

/** The language's open texts, decided as the translation run decides them (planTexts, applyOverrides). */
export async function openTexts(locale: string): Promise<OpenTexts> {
  const config = readJson<{ englishOnly: string[] }>(join(TRANSLATION, "config.json"), { englishOnly: ["operator"] });
  const lock = readJson<Record<string, Record<string, string>>>(join(TRANSLATION, "lock.json"), {});
  const locked = lock[locale] ?? {};
  const overrides = readJson<Record<string, Override>>(join(TRANSLATION, "overrides", `${locale}.json`), {});
  const result: OpenTexts = { open: [], stale: [], differs: [] };
  for (const ns of namespaces().filter((n) => !config.englishOnly.includes(n.file))) {
    const english = flatten((await load("en", ns.file)) ?? {});
    const own = hasOwn(locale, ns.file) ? flatten((await load(locale, ns.file)) ?? {}) : new Map<string, string>();
    const fixed = fixedTexts(ns.file, locale);
    for (const [path, text] of english) {
      const key = `${ns.key}.${path}`,
        hash = englishHash(text),
        override = overrides[key];
      if (override && override.source !== hash) result.stale.push(key);
      if (override?.source === hash && own.get(path) !== override.text) result.differs.push(key);
      if (fixed.has(path)) continue;
      const fresh = !own.has(path) || (locked[key] !== undefined && locked[key] !== hash);
      if (fresh && override?.source !== hash) result.open.push(key);
    }
  }
  return result;
}
