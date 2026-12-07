import { describe, expect, it } from "vitest";
import { ALT_MAX, altTooLong, altWithName } from "../src/mascot/alt.js";
import { stillAlt } from "../src/mascot/mascot.js";

/**
 * Alt texts are at most ALT_MAX characters (code points), as the manifest allows; a cut never splits a
 * character into a lone surrogate, and a text that is too long with the name in it is said, not cut.
 * The figure's name here is a placeholder.
 * src/mascot/alt.ts is byte for byte the admin console's apps/api/src/mascot-alt.ts: change both together.
 */
const EMOJI = "\u{1F600}"; // two UTF-16 code units
const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("mascot alt texts", () => {
  it("keeps an emoji at the last place whole", () => {
    const text = "a".repeat(ALT_MAX - 1) + EMOJI; // 200 characters, 201 code units
    const alt = altWithName({ en: text }, "Nyx");
    expect(alt.en).toBe(text);
    expect(altTooLong({ en: text }, "Nyx")).toEqual([]);
    // The manifest read gives it back whole too.
    expect(
      stillAlt({ manifest: { stills: { "emoji.smile": { alt: { en: text } } } } } as never, "emoji.smile", "en"),
    ).toBe(text);
  });

  it("cuts after a whole emoji at position 200, never inside it", () => {
    const text = "a".repeat(ALT_MAX - 1) + EMOJI + "b";
    const cut = altWithName({ en: text }, "Nyx").en!;
    expect([...cut]).toHaveLength(ALT_MAX);
    expect(cut.endsWith(EMOJI)).toBe(true);
    expect(lone.test(cut)).toBe(false);
    // What a code-unit cut would have left: half an emoji.
    expect(lone.test(text.slice(0, ALT_MAX))).toBe(true);
    expect(altTooLong({ en: text }, "Nyx")).toEqual(["en"]);
    const read = stillAlt({ manifest: { stills: { x: { alt: { en: text } } } } } as never, "x", "en");
    expect(read).toBe(cut);
  });

  it("counts accented letters as one character, a combining mark as its own", () => {
    const precomposed = "é".repeat(ALT_MAX); // é, one code point each
    expect(altWithName({ fr: precomposed }, "Nyx").fr).toBe(precomposed);
    expect(altTooLong({ fr: precomposed }, "Nyx")).toEqual([]);
    const combining = "a".repeat(ALT_MAX - 1) + "é"; // e + combining acute: 201 code points
    expect(altTooLong({ fr: combining, en: "ok" }, "Nyx")).toEqual(["fr"]);
    expect(altWithName({ fr: combining }, "Nyx").fr).toBe("a".repeat(ALT_MAX - 1) + "e");
  });

  it("counts the name in, and names each language that is too long", () => {
    const text = "{name} " + "x".repeat(ALT_MAX - 4); // "Nyx " + 196 = 200
    expect(altTooLong({ en: text, de: text + "!" }, "Nyx")).toEqual(["de"]);
    expect(altWithName({ en: text }, "Nyx").en).toBe("Nyx " + "x".repeat(ALT_MAX - 4));
    expect(altTooLong({ en: text }, "Nyxa")).toEqual(["en"]);
  });
});
