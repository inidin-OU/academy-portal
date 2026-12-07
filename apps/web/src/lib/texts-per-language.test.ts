// Covers translation drafts, reference-language changes and the values sent back to the API.
import { describe, expect, it } from "vitest";
import {
  applyTranslations,
  changeReference,
  counts,
  editRow,
  fingerprint,
  initialState,
  languageList,
  statusOf,
  toSave,
  translationPlan,
  type Language,
} from "./texts-per-language";

const L = (code: string, deepl = true): Language => ({ code, name: code.toUpperCase(), deepl });
const languages = [L("en"), L("de"), L("fr"), L("et")];

describe("texts per language", () => {
  it("fingerprints as the API does (FNV-1a over the trimmed text, line breaks as \\n)", () => {
    // The same vectors are in the API's test (the portal's test/mascot-own-texts.test.ts, the console's
    // test/mascot-texts.test.ts).
    expect(fingerprint("")).toBe("811c9dc5");
    expect(fingerprint("a")).toBe("e40c292c");
    expect(fingerprint("  Hello\r\nworld ")).toBe(fingerprint("Hello\nworld"));
  });

  it("lists the platform's languages, then other stored ones", () => {
    expect(
      languageList(languages, { en: "x", ga: "y", mt: " " }, (c) => `name ${c}`).map((l) => [l.code, l.deepl]),
    ).toEqual([
      ["en", true],
      ["de", true],
      ["fr", true],
      ["et", true],
      ["ga", false],
    ]);
  });

  it("starts from the saved reference, else the preferred language, else English; texts without an origin count as by hand", () => {
    expect(initialState({ de: "Hallo" }, { reference: "de", languages: {} }, languages, "en").reference).toBe("de");
    expect(initialState({ en: "Hi", fr: "Salut" }, null, languages, "fr").reference).toBe("fr");
    const old = initialState({ en: "Hi", de: "Hallo" }, null, languages, "et");
    expect(old.reference).toBe("en");
    expect(statusOf(old, "de")).toBe("hand");
    expect(statusOf(old, "fr")).toBe("empty");
    expect(statusOf(old, "en")).toBe("reference");
  });

  it("shows a language as outdated once the reference changed since it was made, by DeepL or by hand", () => {
    let s = initialState({ en: "Hi" }, null, languages, "en");
    s = applyTranslations(s, { de: "Hallo", fr: "Salut" }, "Hi");
    s = editRow(s, "et", "Tere");
    expect([statusOf(s, "de"), statusOf(s, "fr"), statusOf(s, "et")]).toEqual(["deepl", "deepl", "hand"]);
    s = editRow(s, "en", "Hi there");
    expect([statusOf(s, "de"), statusOf(s, "et")]).toEqual(["outdated", "outdated"]);
    // Edited again in view of the new reference: up to date, by hand.
    s = editRow(s, "de", "Hallo du");
    expect(statusOf(s, "de")).toBe("hand");
    expect(counts(s, languages)).toEqual({ deepl: 0, hand: 1, outdated: 2, empty: 0 });
  });

  it("never plans to overwrite a text by hand: those are asked for apart; languages DeepL lacks are named", () => {
    let s = initialState({ en: "Hi", de: "Hallo (hand)" }, null, [...languages, L("ga", false)], "en");
    s = applyTranslations(s, { fr: "Salut" }, "Hi");
    s = editRow(s, "en", "Hi there");
    expect(translationPlan(s, [...languages, L("ga", false)])).toEqual({
      safe: ["fr", "et"],
      hand: ["de"],
      unsupported: ["ga"],
    });
  });

  it("keeps texts up to date with the old reference up to date when the new reference was", () => {
    let s = initialState({ en: "Hi" }, null, languages, "en");
    s = applyTranslations(s, { de: "Hallo", fr: "Salut" }, "Hi");
    s = changeReference(s, "de");
    expect([statusOf(s, "de"), statusOf(s, "en"), statusOf(s, "fr"), statusOf(s, "et")]).toEqual([
      "reference",
      "hand",
      "deepl",
      "empty",
    ]);
  });

  it("saves every text with where it came from, the reference and empty ones left out of the origin", () => {
    let s = initialState({ en: "Hi", et: "" }, null, languages, "en");
    s = applyTranslations(s, { de: "Hallo" }, "Hi");
    s = editRow(s, "fr", "Salut");
    expect(toSave(s)).toEqual({
      texts: { en: "Hi", de: "Hallo", fr: "Salut", et: "" },
      origin: {
        reference: "en",
        languages: { de: { by: "deepl", from: fingerprint("Hi") }, fr: { by: "hand", from: fingerprint("Hi") } },
      },
    });
    // Read back as saved, the statuses are the same.
    const back = initialState({ en: "Hi", de: "Hallo", fr: "Salut" }, toSave(s).origin, languages, "fr");
    expect([back.reference, statusOf(back, "de"), statusOf(back, "fr")]).toEqual(["en", "deepl", "hand"]);
  });
});
