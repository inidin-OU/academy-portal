import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { READ_SOURCES_TIMEOUT_MS, readSourceFiles } from "@/test/source-files";
import { format, placeholders } from "./format";
import { tagsOf } from "./rich-text";
import en from "./messages/en";
import de from "./messages/de";
import fr from "./messages/fr";
import es from "./messages/es";
import it_ from "./messages/it";
import et from "./messages/et";

type Tree = { [k: string]: string | Tree };
const flatten = (t: Tree, prefix = ""): Record<string, string> =>
  Object.fromEntries(
    Object.entries(t).flatMap(([k, v]) =>
      typeof v === "string" ? [[`${prefix}${k}`, v]] : Object.entries(flatten(v, `${prefix}${k}.`)),
    ),
  );

const english = flatten(en as unknown as Tree);
const others = { de, fr, es, it: it_, et } as unknown as Record<string, Tree>;

describe("message formatting", () => {
  it("fills placeholders and picks plural forms per language", () => {
    expect(format("en", "Hello {name}", { name: "Ada" })).toBe("Hello Ada");
    expect(format("en", "{count, plural, one {# item} other {# items}}", { count: 1 })).toBe("1 item");
    expect(format("en", "{count, plural, =0 {none} one {# item} other {# items}}", { count: 0 })).toBe("none");
    expect(format("de", "{count, plural, one {# Eintrag} other {# Einträge}}", { count: 1200 })).toBe("1.200 Einträge");
    expect(format("fr", "{count, plural, one {# élément} other {# éléments}}", { count: 0 })).toBe("0 élément"); // French: 0 is singular
    expect(
      format("en", "{n} of {total} done ({count, plural, one {# left} other {# left}})", { n: 2, total: 5, count: 3 }),
    ).toBe("2 of 5 done (3 left)");
    expect(format("en", "Missing {x}", {})).toBe("Missing {x}");
  });
});

describe("translations", () => {
  for (const [locale, tree] of Object.entries(others)) {
    const translated = flatten(tree);
    it(`${locale}: every text is translated with the same placeholders`, () => {
      const missing = Object.keys(english).filter((k) => !(k in translated));
      const extra = Object.keys(translated).filter((k) => !(k in english));
      expect(missing, `missing in ${locale}`).toEqual([]);
      expect(extra, `unknown keys in ${locale}`).toEqual([]);
      const mismatched = Object.keys(english).filter(
        (k) => k in translated && placeholders(english[k]!).join() !== placeholders(translated[k]!).join(),
      );
      expect(mismatched, `placeholder mismatch in ${locale}`).toEqual([]);
      // Marked parts (ADR 0239) move within the sentence, but every one stays.
      const tagged = Object.keys(english).filter(
        (k) => k in translated && tagsOf(english[k]!).join() !== tagsOf(translated[k]!).join(),
      );
      expect(tagged, `marked parts differ in ${locale}`).toEqual([]);
      const empty = Object.entries(translated)
        .filter(([, v]) => !v.trim())
        .map(([k]) => k);
      expect(empty, `empty texts in ${locale}`).toEqual([]);
    });
  }
});

describe("the translation run's files (ADR 0240)", () => {
  // The run only adds and updates entries, so a removed or renamed English key stays behind: pnpm i18n:prune.
  const dir = join(__dirname, "translation");
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8")) as Record<string, object>;
  it("lock.json names only texts English has", () => {
    for (const [locale, entries] of Object.entries(read("lock.json"))) {
      const gone = Object.keys(entries).filter((k) => !(k in english));
      expect(gone, `lock.json ${locale}: run pnpm i18n:prune`).toEqual([]);
    }
  });
  // Sorted, a new entry lands at its place instead of at the end of its language's block, where every branch
  // added and two branches always clashed (ADR 0560). Code-unit order, as the scripts write it.
  it("lock.json and the overrides are sorted by key", () => {
    const sorted = (o: object) => Object.keys(o).every((k, i, keys) => i === 0 || keys[i - 1]! < k);
    const lock = read("lock.json");
    expect(sorted(lock), "lock.json: run pnpm i18n:lock").toBe(true);
    for (const [locale, entries] of Object.entries(lock))
      expect(sorted(entries), `lock.json ${locale}: run pnpm i18n:lock`).toBe(true);
    for (const file of readdirSync(join(dir, "overrides")).filter((f) => f.endsWith(".json")))
      expect(sorted(read(`overrides/${file}`)), `overrides/${file}: run pnpm i18n:lock`).toBe(true);
  });
  it("the overrides name only texts English has", () => {
    for (const file of readdirSync(join(dir, "overrides")).filter((f) => f.endsWith(".json"))) {
      const gone = Object.keys(read(`overrides/${file}`)).filter((k) => !(k in english));
      expect(gone, `overrides/${file}: run pnpm i18n:prune`).toEqual([]);
    }
  });
});

describe("interface code", () => {
  // The screens' code (app/ and components/), read once for both cases.
  const root = join(__dirname, "../..");
  let screens: { name: string; text: string }[];
  beforeAll(async () => {
    const parts = await Promise.all(
      ["app", "components"].map(async (dir) =>
        (await readSourceFiles(join(root, dir), (f) => f.endsWith(".tsx"))).map((f) => ({
          name: `${dir}/${f.name}`,
          text: f.text,
        })),
      ),
    );
    screens = parts.flat();
  }, READ_SOURCES_TIMEOUT_MS);
  // Visible English text between JSX tags, outside {expressions}: should come from the catalogs instead.
  it("has no hard-coded English text in JSX", () => {
    const offenders: string[] = [];
    for (const { name, text: src } of screens) {
      src.split("\n").forEach((line, i) => {
        const text = line.replace(/\{[^}]*\}/g, "");
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        // Text right before a closing tag, text with spaces before any tag, or a sentence alone on a JSX line.
        const m =
          />\s*([A-Za-z][A-Za-z ,'!?’-]*[A-Za-z!?.…])\s*<\//.exec(text) ??
          />\s*([A-Za-z][A-Za-z,'!?’-]* [A-Za-z ,'!?’.-]+)\s*</.exec(text) ??
          /^\s+([A-Z][a-z]+(?: [a-z]+){1,}[.!?…]?)\s*$/.exec(text);
        if (m && !/^(Academy|Google|Microsoft|GitHub|OK|JavaScript|Python)$/.test(m[1]!.trim()))
          offenders.push(`${name}:${i + 1}: ${m[1]!.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  // One text shown as one is one catalog entry, translated whole (ADR 0239): no sentence split over a
  // line break or into "…Before"/"…After" keys; such a text uses RichText with marked parts instead.
  it("keeps texts that are read as one in one entry", () => {
    const offenders: string[] = [];
    for (const { name, text } of screens) {
      text.split("\n").forEach((line, i) => {
        if (
          /\{t\("[^"]+"[^}]*\)\}\s*<br\s*\/>\s*(<[a-z]+[^>]*>)?\{t\(/.test(line) ||
          (/t\("[\w.]+Before"/.test(line) && /t\("[\w.]+After"/.test(line))
        )
          offenders.push(`${name}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe("the catalogue's ranking (P2B Art. 5, ADR 0331)", () => {
  it("is explained in every language, not only in English", () => {
    const keys = Object.keys(english).filter((k) => k.startsWith("catalog.rankingPage."));
    expect(keys.length).toBeGreaterThanOrEqual(8);
    for (const [locale, tree] of Object.entries(others)) {
      const texts = flatten(tree);
      for (const k of keys) {
        expect(texts[k], `${locale} ${k}`).toBeTruthy();
        expect(texts[k], `${locale} ${k}`).not.toBe(english[k]);
      }
    }
  });
});
