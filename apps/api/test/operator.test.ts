import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DpaSection, OwnLegalTextView, OperatorView, PortalContext } from "@academy/contracts";
import { DPA_VERSION } from "../src/legal/dpa.js";
import { forgetOperator } from "../src/operator/operator.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { TEST_OPERATOR } from "./global-setup.js";

/**
 * The operator's data from the database (ADR 0269): nothing in the code names the company that
 * runs the project's hosted installation, the portal shows what platform_operator holds, neutral
 * placeholders without it, and that installation's values come only onto a database that existed before.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
let ctx: TestContext;
const get = (url: string) => ctx.app.inject({ method: "GET", url });
const sql = () => ctx.services.sql;
async function reset() {
  await sql()`delete from platform_operator`;
  await sql()`delete from platform_legal_texts`;
  await sql().unsafe(TEST_OPERATOR);
  forgetOperator(sql());
}

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await reset();
  await ctx.close();
});

describe("the operator's data (ADR 0269)", () => {
  it("shows what platform_operator holds, the logo from the database, within the portal's context", async () => {
    const context = (await get("/v1/portal/context?host=localhost")).json() as PortalContext;
    expect(context.operator).toMatchObject({
      configured: true,
      mode: "saas",
      product: "Test Academy",
      company: "Test Operator Ltd",
      address: ["1 Test Street", "10115 Berlin", "Germany"],
      registrationNumber: "HRB 1",
      vatNumber: null,
      logo: null,
    });
    expect((await get("/v1/public/operator/logo")).statusCode).toBe(404);

    // A logo saved by the admin console: a 1×1 PNG.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64",
    );
    await sql()`update platform_operator set logo = ${png}, logo_type = 'image/png', logo_width = 1, logo_height = 1, logo_alt = 'Test logo', product_name = 'Renamed Academy', updated_at = now()`;
    forgetOperator(sql());
    const view = (await get("/v1/public/operator")).json() as OperatorView;
    expect(view).toMatchObject({ product: "Renamed Academy", logo: { width: 1, height: 1, alt: "Test logo" } });
    const logo = await get(view.logo!.url);
    expect(logo.statusCode).toBe(200);
    expect(logo.headers["content-type"]).toBe("image/png");
    expect(logo.rawPayload.equals(png)).toBe(true);
    await reset();
  });

  it("fills the withdrawal information in, and takes the operator's own text per language (ADR 0280)", async () => {
    await sql()`delete from legal_documents where key = 'withdrawal'`;
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    const template = (await get("/v1/legal/withdrawal/text")).json() as OwnLegalTextView;
    // The template in German, English and Estonian (ADR 0563); readers of any other language get English.
    expect(template).toMatchObject({
      source: "own",
      template: true,
      defaultLanguage: "en",
      texts: [
        { language: "de", title: "Widerrufsbelehrung", translatedFrom: null },
        { language: "en", title: "Right of withdrawal", translatedFrom: null },
        { language: "et", title: "Taganemisõigus", translatedFrom: null },
      ],
    });
    const [de, en, et] = template.texts.map((t) => t.html);
    expect(de).toContain(
      "Test Operator Ltd, 1 Test Street, 10115 Berlin, Germany, E-Mail: privacy@operator.test, Tel.: +49 30 1,",
    );
    expect(en).toContain(
      "Test Operator Ltd, 1 Test Street, 10115 Berlin, Germany, email: privacy@operator.test, phone: +49 30 1,",
    );
    for (const html of [de, en, et]) {
      expect(html).toContain("/cancel?type=withdrawal");
      expect(html).not.toMatch(/\{(company|address|email|phone|cancelUrl|product)\}/);
      // Each says when the right ends early (digital content, services) and has the model form.
      expect(html!.match(/<h2>/g)).toHaveLength(4);
    }
    expect(de).toContain("<h2>Vorzeitiges Erlöschen des Widerrufsrechts</h2>");
    expect(en).toContain("<h2>When the right of withdrawal ends early</h2>");
    expect(et).toContain("<h2>Taganemisõiguse ennetähtaegne lõppemine</h2>");
    // The ways of ADR 0281, not the footer button it removed.
    expect(de).toContain("„Mein Konto“ → „Verträge“");
    expect(de).not.toContain("Vertrag hier widerrufen");

    // The operator's own texts (Markdown made HTML by the console): every language, details filled in escaped.
    await sql()`insert into legal_documents (key, source, default_language) values ('withdrawal', 'own', 'en')`;
    await sql()`insert into platform_legal_texts (key, language, title, markdown, html) values
      ('withdrawal', 'en', 'Right of withdrawal', 'Write to {company}, {email}.', '<h2>Withdrawal</h2><p>Write to {company}, {email}.</p>')`;
    await sql()`insert into platform_legal_texts (key, language, title, markdown, html, translated_from) values
      ('withdrawal', 'fr', null, 'Écrivez à {company}.', '<p>Écrivez à {company}.</p>', 'en')`;
    await sql()`update platform_operator set company_name = 'Test & <Operator> Ltd'`;
    forgetOperator(sql());
    const own = (await get("/v1/legal/withdrawal/text")).json() as OwnLegalTextView;
    expect(own).toMatchObject({ source: "own", template: false, defaultLanguage: "en" });
    expect(own.texts).toEqual([
      {
        language: "en",
        title: "Right of withdrawal",
        html: "<h2>Withdrawal</h2><p>Write to Test &amp; &lt;Operator&gt; Ltd, privacy@operator.test.</p>",
        translatedFrom: null,
        updatedAt: expect.any(String),
      },
      {
        language: "fr",
        title: null,
        html: "<p>Écrivez à Test &amp; &lt;Operator&gt; Ltd.</p>",
        translatedFrom: "en",
        updatedAt: expect.any(String),
      },
    ]);
    expect((await get("/v1/legal")).json().documents.withdrawal).toBe("own");
    // Set to its own text but nothing written: not published (the template only stands in without a setting).
    await sql()`delete from platform_legal_texts where key = 'withdrawal'`;
    expect((await get("/v1/legal/withdrawal/text")).statusCode).toBe(404);
    expect((await get("/v1/legal")).json().documents.withdrawal).toBeUndefined();
    await sql()`delete from legal_documents where key = 'withdrawal'`;
    await reset();
  });

  it("builds the agreements from the operator's party and facts, and keeps them drafts while any is missing", async () => {
    const dpa = (await get("/v1/public/contracts/dpa")).json() as { version: string; sections: DpaSection[] };
    const text = JSON.stringify(dpa.sections);
    // The party (the issuer settings under Finances may override its name and address).
    expect(text).toContain("Tess Operator, privacy@operator.test");
    expect(text).toContain("Test Hosting GmbH, Berlin");
    expect(text).toContain("governed by German law. The courts of Berlin have jurisdiction");
    expect(text).toContain("Daily backups.");
    expect(text).not.toContain("to be confirmed");
    expect(dpa.version).toBe(DPA_VERSION);
    const terms = JSON.stringify(
      ((await get("/v1/public/contracts/terms")).json() as { sections: DpaSection[] }).sections,
    );
    expect(terms).toContain("These Terms are governed by German law");
    expect(terms).toContain("for the use of Test Academy");

    // A new revision of the facts is a new version to accept.
    await sql()`update platform_operator set dpa_revision = 'r2', dpa_measures = dpa_measures - '8'`;
    forgetOperator(sql());
    const changed = (await get("/v1/public/contracts/dpa")).json() as { version: string; sections: DpaSection[] };
    expect(changed.version).toBe(`${DPA_VERSION}.r2`);
    expect(JSON.stringify(changed.sections)).toContain("[to be confirmed by the operator]");

    // Nothing set: neutral, and the agreement says what is missing.
    await sql()`delete from platform_operator`;
    forgetOperator(sql());
    const neutral = (await get("/v1/public/operator")).json() as OperatorView;
    expect(neutral).toMatchObject({
      configured: false,
      product: "Academy",
      company: null,
      address: [],
      registrationNumber: null,
      vatNumber: null,
      logo: null,
      mode: "single",
    });
    expect((await get("/v1/public/contracts/dpa")).statusCode).toBe(404);
    // Configure only the synthetic multi-organisation mode; all party details remain missing.
    await sql()`insert into platform_operator (id, operation_mode) values (true, 'saas')`;
    forgetOperator(sql());
    const draft = JSON.stringify(
      ((await get("/v1/public/contracts/dpa")).json() as { sections: DpaSection[] }).sections,
    );
    expect(draft).toContain("[to be confirmed by the operator]");
    const withdrawal = (await get("/v1/legal/withdrawal/text")).json() as OwnLegalTextView;
    expect(withdrawal.texts[0]!.html).toContain(
      "[Name des Anbieters], [Anschrift], E-Mail: [E-Mail-Adresse], Tel.: [Telefonnummer],",
    );
    // An unset detail stands in the text's language.
    expect(withdrawal.texts[1]!.html).toContain(
      "[name of the provider], [address], email: [email address], phone: [phone number],",
    );
    expect(withdrawal.texts[2]!.html).toContain("[teenuseosutaja nimi], [aadress], e-post: [e-posti aadress]");
    await reset();
  });

  // The migration isn't in the public repository (scripts/public-export.sh): there this one skips.
  it.skipIf(!existsSync(join(root, "apps/api/migrations/0328_our_operator_data.sql")))(
    "fills the hosted installation's values only into a database that existed before, never into a new installation",
    async () => {
      const fill = readFileSync(join(root, "apps/api/migrations/0328_our_operator_data.sql"), "utf8");
      await sql()`delete from platform_operator`;
      const [first] = await sql()<
        { appliedAt: Date }[]
      >`select applied_at from schema_migrations where name = '0001_init.sql'`;
      try {
        // A new installation: every migration in one transaction, so its first one was applied "now".
        await sql().begin(async (tx) => {
          await tx`update schema_migrations set applied_at = now() where name = '0001_init.sql'`;
          await tx.unsafe(fill);
        });
        expect(await sql()`select 1 from platform_operator`).toHaveLength(0);
        // Our server: its first migration long ago.
        await sql()`update schema_migrations set applied_at = now() - interval '200 days' where name = '0001_init.sql'`;
        await sql().unsafe(fill);
        const [row] = await sql()<{ company: boolean; logo: boolean; subs: number; measures: number }[]>`
        select company_name is not null as company, logo is not null as logo, jsonb_array_length(dpa_sub_processors) as subs,
               (select count(*)::int from jsonb_object_keys(dpa_measures)) as measures from platform_operator`;
        expect(row).toEqual({ company: true, logo: true, subs: 5, measures: 5 });
        expect(
          await sql()`select 1 from platform_legal_texts where key = 'withdrawal' and language = 'de'`,
        ).toHaveLength(1);
        forgetOperator(sql());
        const dpa = (await get("/v1/public/contracts/dpa")).json() as { version: string; sections: DpaSection[] };
        expect(dpa.version).toBe(DPA_VERSION);
        expect(JSON.stringify(dpa.sections)).not.toContain("to be confirmed");
      } finally {
        await sql()`update schema_migrations set applied_at = ${first!.appliedAt} where name = '0001_init.sql'`;
        await reset();
      }
    },
  );
});
