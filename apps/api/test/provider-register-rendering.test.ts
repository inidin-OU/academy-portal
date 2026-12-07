import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LegalTextView } from "@academy/contracts";
import { forgetOperator, operatorSettings, type OperatorRow } from "../src/operator/operator.js";
import { fillHtml } from "../src/operator/legal-texts.js";
import { fillProviders, providersHtml, sortProviders, type ProviderRow } from "../src/operator/providers.js";
import { providerBlocks, providerRows } from "./fixtures/provider-register.js";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * {providers} in the operator's own legal texts (ADR 0359): the provider register as one table, in
 * the text's language, every value escaped, the same string as the website renders (the shared
 * fixture). Empty without rows, so a text with the placeholder reads as before.
 */

type FixtureRow = (typeof providerRows)[number];
const row = (r: FixtureRow, more: Partial<ProviderRow> = {}): ProviderRow => ({
  position: r.position,
  name: r.name,
  legalName: r.legal_name,
  address: r.address,
  country: r.country,
  area: r.area,
  purpose: r.purpose as Record<string, unknown>,
  transfer: r.transfer,
  retentionDays: r.retention_days,
  noTraining: r.no_training,
  privacyUrl: r.privacy_url,
  inPrivacy: true,
  dpaSubProcessor: false,
  dpaService: null,
  dpaLocation: null,
  dpaWhen: null,
  ...more,
});
const rows = providerRows.map((r) => row(r));
const base = providerRows[2]!;

let ctx: TestContext;
const sql = () => ctx.services.sql;
const DOC = "disclaimer";

async function clean() {
  await sql()`delete from platform_providers`;
  await sql()`delete from platform_legal_texts where key = ${DOC}`;
  await sql()`delete from legal_documents where key = ${DOC}`;
  forgetOperator(sql());
}

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await clean();
  await ctx.close();
});

describe("the provider register in own legal texts (ADR 0359)", () => {
  it("renders the shared fixture byte for byte in English and German", () => {
    expect(providersHtml(rows, "en")).toBe(providerBlocks.en);
    expect(providersHtml(rows, "de")).toBe(providerBlocks.de);
  });

  it("orders by area, position, then name by code point", () => {
    const names = sortProviders([
      row(base, { name: "b", area: "other" }),
      row(base, { name: "a", area: "other", position: 2 }),
      row(base, { name: "Z", area: "other" }),
      row(base, { name: "c", area: "hosting", position: 9 }),
      row(base, { name: "u", area: "unknown_area" }),
    ]).map((r) => r.name);
    expect(names).toEqual(["c", "Z", "b", "a", "u"]);
  });

  it("escapes every value and links the name to its privacy page only over https", () => {
    const html = providersHtml(
      [
        row(base, {
          name: `A&B <i>"x"</i>`,
          legalName: "<script>",
          address: `"Street" & <b>`,
          privacyUrl: `https://p.test/?a=1&b="2"<`,
          purpose: { en: `<img src=x onerror="y">` },
        }),
      ],
      "en",
    );
    expect(html).toContain(
      `<strong><a href="https://p.test/?a=1&amp;b=&quot;2&quot;&lt;" rel="noopener noreferrer">A&amp;B &lt;i&gt;&quot;x&quot;&lt;/i&gt;</a></strong>`,
    );
    expect(html).toContain("<td>&lt;script&gt;<br>&quot;Street&quot; &amp; &lt;b&gt;</td>");
    expect(html).toContain("Email: &lt;img src=x onerror=&quot;y&quot;&gt;");
    expect(html).not.toMatch(/<(script|img|i|b)[ >]/);
    // Not https: no link.
    for (const url of ["http://p.test/", "javascript:alert(1)", " https://p.test/"]) {
      expect(providersHtml([row(base, { privacyUrl: url })], "en")).toContain("<strong>Mailer B</strong>");
    }
  });

  it("is empty without rows listed in the privacy policy", () => {
    expect(providersHtml([], "en")).toBe("");
    expect(providersHtml([row(base, { inPrivacy: false })], "en")).toBe("");
  });

  it("falls back to English texts and purposes, country names in the text's language, then the area label alone", () => {
    const pl = providersHtml(
      [
        row(base, { purpose: { en: "Sending emails" }, country: "DE" }),
        row(base, { name: "N", purpose: { pl: "" }, country: "ZZZ" }),
      ],
      "pl",
    );
    expect(pl).toContain(
      "<p>The service providers that receive personal data from us, with the company we have the contract with:</p>",
    );
    expect(pl).toContain(
      "<td><strong>Mailer B</strong><br>Email: Sending emails</td><td>Mail B AB</td><td>Niemcy</td>",
    );
    // An empty purpose counts as none; an invalid code gives an empty cell.
    expect(pl).toContain("<td><strong>N</strong><br>Email</td><td>Mail B AB</td><td></td>");
    const fr = providersHtml(
      [row(base, { purpose: { de: "Nur Deutsch" }, country: "EU", noTraining: true, retentionDays: 7 })],
      "fr",
    );
    expect(fr).toContain("<br>E-mail N’est pas utilisé pour entraîner ses modèles.</td>");
    expect(fr).toContain("<td>Union européenne</td>");
    expect(fr).toContain("<td>Jusqu’à 7 jours</td>");
  });

  it("fills a paragraph of its own and a bare placeholder, after the operator's details, without $ patterns", () => {
    const block = providersHtml([row(base, { name: "$& {company} $1" })], "en");
    expect(block).toContain("<strong>$&amp; {company} $1</strong>");
    expect(fillProviders("<h2>4.</h2><p>{providers}</p><p>See {providers}.</p>", block)).toBe(
      `<h2>4.</h2>${block}<p>See ${block}.</p>`,
    );
    expect(fillProviders("<h2>4.</h2><p>{providers}</p><p>end</p>", "")).toBe("<h2>4.</h2><p>end</p>");

    const operator = {
      companyName: "Op Ltd",
      address: null,
      email: null,
      phone: null,
      productName: "Academy",
      providers: [row(base, { name: "{company}" })],
    } as unknown as OperatorRow;
    const html = fillHtml("<p>{company}</p><p>{providers}</p>", operator, "https://portal.test", "en");
    expect(html.startsWith("<p>Op Ltd</p><p>The service providers")).toBe(true);
    expect(html).toContain("<strong>{company}</strong>");
    // Without the placeholder the text stays as it was.
    expect(fillHtml("<p>{company}</p>", operator, "https://portal.test", "en")).toBe("<p>Op Ltd</p>");
  });

  it("shows the register's active rows in an own text from the database, in each text's language", async () => {
    await clean();
    await sql()`insert into legal_documents (key, source, default_language) values (${DOC}, 'own', 'en')`;
    for (const [language, html] of [
      ["en", "<h2>4. Recipients</h2><p>{providers}</p><p>More.</p>"],
      ["de", "<h2>4. Empfänger</h2><p>{providers}</p>"],
    ]) {
      await sql()`insert into platform_legal_texts (key, language, title, markdown, html, updated_at) values (${DOC}, ${language!}, null, '{providers}', ${html!}, now())`;
    }
    const text = async () => {
      forgetOperator(sql());
      const res = await ctx.app.inject({ method: "GET", url: `/v1/legal/${DOC}/text` });
      expect(res.statusCode).toBe(200);
      const view = res.json() as Extract<LegalTextView, { source: "own" }>;
      return Object.fromEntries(view.texts.map((t) => [t.language, t.html]));
    };
    // Empty register: the placeholder's paragraph goes.
    expect(await text()).toEqual({ en: "<h2>4. Recipients</h2><p>More.</p>", de: "<h2>4. Empfänger</h2>" });

    for (const r of providerRows) {
      await sql()`insert into platform_providers (position, name, legal_name, address, country, area, purpose, transfer, retention_days, no_training, privacy_url, note, dpa_since)
        values (${r.position}, ${r.name}, ${r.legal_name}, ${r.address}, ${r.country}, ${r.area}, ${sql().json(r.purpose)}, ${r.transfer}, ${r.retention_days}, ${r.no_training}, ${r.privacy_url}, 'internal note', '2026-01-01')`;
    }
    // Not shown: inactive, or not in the privacy policy.
    await sql()`insert into platform_providers (name, legal_name, area, active) values ('Gone', 'Gone Ltd', 'other', false)`;
    await sql()`insert into platform_providers (name, legal_name, area, in_privacy, dpa_sub_processor, dpa_service, dpa_location) values ('Annex only', 'Annex Ltd', 'other', false, true, 'S', 'L')`;
    const filled = await text();
    expect(filled.en).toBe(`<h2>4. Recipients</h2>${providerBlocks.en}<p>More.</p>`);
    expect(filled.de).toBe(`<h2>4. Empfänger</h2>${providerBlocks.de}`);
    expect(filled.en).not.toContain("internal note");
    // The register comes with the operator's data (one cached read).
    expect((await operatorSettings(sql())).providers).toHaveLength(providerRows.length + 1);
    await clean();
  });
});
