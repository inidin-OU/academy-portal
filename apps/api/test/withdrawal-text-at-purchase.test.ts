import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * Migration 0346: the own withdrawal text says the button is also at the purchase itself (Purchases &
 * invoices, the Pro page), in every language, in the HTML the pages show and the Markdown the console
 * edits; only where the wording of migration 0345 is there, and running again changes nothing.
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;
const m0345 = readFileSync(new URL("../migrations/0345_withdrawal_function_location.sql", import.meta.url), "utf8");
const m0346 = readFileSync(new URL("../migrations/0346_withdraw_at_purchase.sql", import.meta.url), "utf8");

/** The text before 0345 (its placeholder), and what the sentence says after 0346, in Markdown. */
const texts: Record<string, [string, string]> = {
  en: [
    "using the withdrawal function at [insert URL or exact location of the withdrawal function]. If",
    "open “My account” → “My contracts”, or the purchase itself under “Purchases & invoices” or on the Pro page, and choose “Withdraw from contract here”. If",
  ],
  de: [
    "über die Widerrufsfunktion unter [URL oder genaue Position der Widerrufsfunktion einfügen] ausüben. Wenn",
    "öffnen Sie „Mein Konto“ → „Meine Verträge“ oder den Kauf selbst unter „Käufe & Rechnungen“ bzw. auf der Pro-Seite und wählen Sie „Vertrag hier widerrufen“. Wenn",
  ],
  fr: [
    "la fonction de rétractation disponible à l'adresse [insérer l'URL ou l'emplacement exact de la fonction de rétractation]. Si",
    "ouvrez « Mon compte » → « Mes contrats », ou l'achat lui-même dans « Achats et factures » ou sur la page Pro, et choisissez « Exercer le droit de rétractation ici ». Si",
  ],
  es: [
    "la función de desistimiento disponible en [insertar URL o ubicación exacta de la función de desistimiento]. Si",
    "abra «Mi cuenta» → «Mis contratos», o la propia compra en «Compras y facturas» o en la página de Pro, y elija «Desistir del contrato aquí». Si",
  ],
  it: [
    "la funzione di recesso disponibile all’indirizzo [inserire l’URL o l’ubicazione esatta della funzione di recesso]. Se",
    "apri «Il mio account» → «I miei contratti», oppure l’acquisto stesso in «Acquisti e fatture» o nella pagina Pro, e scegli «Recedi dal contratto qui». Se",
  ],
  et: [
    "kasutades taganemisfunktsiooni aadressil [sisestage URL või taganemisfunktsiooni täpne asukoht]. Kui",
    "avage „Minu konto” → „Minu lepingud” või ost ise jaotises „Ostud ja arved” või Pro lehel ja valige „Taganen lepingust”. Kui",
  ],
};

const rows = () => sql()<{ language: string; markdown: string; html: string; updatedAt: Date }[]>`
  select language, markdown, html, updated_at from platform_legal_texts where key = 'withdrawal' order by language`;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
  await ctx.close();
});

describe("withdrawal text: the button at the purchase itself (migration 0346)", () => {
  it("adds the purchase in HTML and Markdown in all six languages, after 0345", async () => {
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    for (const [language, [before]] of Object.entries(texts))
      await sql()`insert into platform_legal_texts (key, language, markdown, html) values ('withdrawal', ${language}, ${before}, ${`<p>${before}</p>`})`;
    await sql().unsafe(m0345);
    await sql().unsafe(m0346);
    const after = await rows();
    expect(after.map((r) => r.language)).toEqual(["de", "en", "es", "et", "fr", "it"]);
    for (const r of after) {
      const [, sentence] = texts[r.language]!;
      expect(r.markdown, r.language).toContain(sentence);
      // HTML writes the menu label's "&" as an entity.
      expect(r.html, r.language).toContain(sentence.replace("&", "&amp;"));
      expect(`${r.markdown}${r.html}`, r.language).not.toContain("Pro page)");
      expect(`${r.markdown}${r.html}`, r.language).not.toMatch(/\((for|bei|pour|para|per) Pro|Pro puhul/);
    }
  });

  it("changes nothing on a second run, nor in a text without the 0345 wording", async () => {
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    const [, en] = texts.en!;
    await sql()`insert into platform_legal_texts (key, language, markdown, html, updated_at) values
      ('withdrawal', 'en', ${en}, ${`<p>${en.replace("&", "&amp;")}</p>`}, '2026-01-01T00:00:00Z'),
      ('withdrawal', 'de', 'Unsere eigenen Worte.', '<p>Unsere eigenen Worte.</p>', '2026-01-01T00:00:00Z')`;
    await sql().unsafe(m0346);
    await sql().unsafe(m0346);
    const after = await rows();
    expect(after.find((r) => r.language === "en")).toMatchObject({
      markdown: en,
      html: `<p>${en.replace("&", "&amp;")}</p>`,
    });
    expect(after.find((r) => r.language === "de")).toMatchObject({
      markdown: "Unsere eigenen Worte.",
      html: "<p>Unsere eigenen Worte.</p>",
    });
    for (const r of after) expect(r.updatedAt.toISOString(), r.language).toBe("2026-01-01T00:00:00.000Z");
  });
});
