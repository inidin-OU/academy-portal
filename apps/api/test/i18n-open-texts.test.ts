// Every language the web app has is complete (ADR 0240): no text a translation run would still send, no override
// written for an earlier English, and no valid override the catalog lacks. Reads the catalogs only, no network.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "../scripts/i18n/catalog";
import { openTexts } from "../scripts/i18n/open-texts";

const languages = readdirSync(MESSAGES).filter((d) => d !== "en" && statSync(join(MESSAGES, d)).isDirectory());

describe("the web app's translations", () => {
  it("has languages besides English", () => {
    expect(languages.length).toBeGreaterThan(0);
  });

  for (const locale of languages)
    it(`leaves nothing open in ${locale}`, async () => {
      // A text here: write it by hand into translation/overrides/<locale>.json for the English as it is, or run
      // pnpm i18n:translate --locale <locale>; then pnpm i18n:lock (CONTRIBUTING.md).
      expect(await openTexts(locale)).toEqual({ open: [], stale: [], differs: [] });
    });
});
