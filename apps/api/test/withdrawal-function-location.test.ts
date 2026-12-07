import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * Migration 0345: the own withdrawal text names where the withdrawal function is, in every language,
 * in the HTML the pages show and the Markdown the console edits; a text without the placeholder keeps its words.
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;
const migration = readFileSync(new URL("../migrations/0345_withdrawal_function_location.sql", import.meta.url), "utf8");

const placeholders: Record<string, [string, string]> = {
  en: [
    "using the withdrawal function at [insert URL or exact location of the withdrawal function]. If",
    "“Withdraw from contract here”. If",
  ],
  de: [
    "über die Widerrufsfunktion unter [URL oder genaue Position der Widerrufsfunktion einfügen] ausüben. Wenn",
    "„Vertrag hier widerrufen“. Wenn",
  ],
  fr: [
    "la fonction de rétractation disponible à l'adresse [insérer l'URL ou l'emplacement exact de la fonction de rétractation]. Si",
    "« Exercer le droit de rétractation ici ». Si",
  ],
  es: [
    "la función de desistimiento disponible en [insertar URL o ubicación exacta de la función de desistimiento]. Si",
    "«Desistir del contrato aquí». Si",
  ],
  it: [
    "la funzione di recesso disponibile all’indirizzo [inserire l’URL o l’ubicazione esatta della funzione di recesso]. Se",
    "«Recedi dal contratto qui». Se",
  ],
  et: [
    "kasutades taganemisfunktsiooni aadressil [sisestage URL või taganemisfunktsiooni täpne asukoht]. Kui",
    "„Taganen lepingust”. Kui",
  ],
};

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
  await ctx.close();
});

describe("withdrawal text: where the withdrawal function is (migration 0345)", () => {
  it("replaces the placeholder in HTML and Markdown in all six languages", async () => {
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    for (const [language, [before]] of Object.entries(placeholders)) {
      // The console escapes brackets in Markdown at times; both spellings are covered.
      const markdown = language === "de" ? before.replace("[", "\\[").replace("]", "\\]") : before;
      await sql()`insert into platform_legal_texts (key, language, markdown, html) values ('withdrawal', ${language}, ${markdown}, ${`<p>${before}</p>`})`;
    }
    await sql().unsafe(migration);
    const rows = await sql()<{ language: string; markdown: string; html: string }[]>`
      select language, markdown, html from platform_legal_texts where key = 'withdrawal' order by language`;
    expect(rows.map((r) => r.language)).toEqual(["de", "en", "es", "et", "fr", "it"]);
    for (const r of rows) {
      const [, after] = placeholders[r.language]!;
      expect(r.html, r.language).toContain(after);
      expect(r.markdown, r.language).toContain(after);
      expect(`${r.html}${r.markdown}`, r.language).not.toMatch(/\[|\]/);
    }
    expect(rows.find((r) => r.language === "et")!.html).toContain("„Minu konto” → „Minu lepingud”");
  });

  it("leaves a text without the placeholder as it is, and running again changes nothing", async () => {
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    await sql()`insert into platform_legal_texts (key, language, markdown, html, updated_at) values
      ('withdrawal', 'en', 'Our own words.', '<p>Our own words.</p>', '2026-01-01T00:00:00Z')`;
    await sql().unsafe(migration);
    await sql().unsafe(migration);
    const [row] = await sql()<{ markdown: string; html: string; updatedAt: Date }[]>`
      select markdown, html, updated_at from platform_legal_texts where key = 'withdrawal' and language = 'en'`;
    expect(row).toMatchObject({ markdown: "Our own words.", html: "<p>Our own words.</p>" });
    expect(row!.updatedAt.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});
