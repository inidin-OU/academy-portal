import { describe, expect, it } from "vitest";
import { LANGUAGES, languageName, locales, preparedLocales, readsAloud, textLocale, textLocales } from "./languages";

describe("interface languages", () => {
  it("are the 22 EU languages a speech provider speaks, without Irish and Maltese", () => {
    expect(preparedLocales).toHaveLength(22);
    expect(new Set(preparedLocales).size).toBe(22);
    expect(preparedLocales).not.toContain("ga");
    expect(preparedLocales).not.toContain("mt");
    expect(Object.keys(LANGUAGES).sort()).toEqual([...preparedLocales].sort());
  });

  it("are in use only as decided: English, German, French, Spanish, Italian and Estonian", () => {
    expect([...locales]).toEqual(["en", "de", "fr", "es", "it", "et"]);
    for (const l of locales) expect(preparedLocales).toContain(l);
  });

  it("offer only languages of the list, English first", () => {
    expect(textLocales[0]).toBe("en");
    for (const l of textLocales) expect(locales).toContain(l);
  });

  it("answer in English where a language's texts are not written yet", () => {
    expect(textLocale("de")).toBe("de");
    expect(textLocale("et")).toBe(textLocales.includes("et" as never) ? "et" : "en");
    expect(textLocale(null)).toBe("en");
    expect(textLocale("xx")).toBe("en");
  });

  it("know who reads each language aloud: Estonian and Lithuanian only OpenAI", () => {
    for (const l of preparedLocales) expect(LANGUAGES[l].speech.openai).toBe(true);
    expect(preparedLocales.filter((l) => LANGUAGES[l].speech.mistral === false)).toEqual(["et", "lt"]);
    expect(preparedLocales.filter((l) => LANGUAGES[l].speech.mistral === "own_voice")).toEqual([
      "bg",
      "hr",
      "cs",
      "da",
      "fi",
      "el",
      "lv",
      "sk",
      "sl",
      "sv",
    ]);
  });

  it("name languages in English for prompts, also outside the list", () => {
    expect(languageName("hu")).toBe("Hungarian");
    expect(languageName("et")).toBe("Estonian");
    expect(languageName("ja")).toBe("Japanese");
    expect(languageName(null)).toBe("English");
  });

  it("use DeepL's codes with the European variants", () => {
    expect(LANGUAGES.en.deepl).toBe("EN-GB");
    expect(LANGUAGES.pt.deepl).toBe("PT-PT");
    expect(LANGUAGES.et.deepl).toBe("ET");
  });
});

describe("who reads a language aloud", () => {
  it("OpenAI and Azure all, Mistral its ready voices and an own voice only with one in its list", () => {
    expect(readsAloud("openai", "et")).toBe(true);
    expect(readsAloud("azure", "lt")).toBe(true);
    expect(readsAloud("mistral", "de")).toBe(true);
    expect(readsAloud("mistral", "et")).toBe(false);
    expect(readsAloud("mistral", "fi")).toBe(false);
    expect(readsAloud("mistral", "fi", ["de", "fi"])).toBe(true);
    expect(readsAloud("mistral", "et", ["et"])).toBe(false);
    expect(readsAloud("anthropic", "de")).toBe(false);
  });
});
