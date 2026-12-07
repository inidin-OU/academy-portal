import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * Migration 0394: the own legal texts lose their empty headings ("## " lines in the Markdown and
 * <h2></h2> in the HTML, as migration 0337 made them from blocks with an empty heading); nothing else
 * changes, a text without them keeps its date, and running again changes nothing.
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;
const migration = readFileSync(
  new URL("../migrations/0394_legal_texts_without_empty_headings.sql", import.meta.url),
  "utf8",
);

const IMPRINT_MD =
  "## \n\n**{company}**  \n6 Example Street\n\n##\n\nVAT number: EE1\n\n## Contact\n\nEmail: {email}\n\n#hashtag stays\n";
const IMPRINT_HTML =
  "<h2></h2>\n<p><strong>{company}</strong><br />6 Example Street</p>\n<h2></h2>\n<p>VAT number: EE1</p>\n<h2>Contact</h2>\n<p>Email: {email}</p>\n<h3> &nbsp;</h3><p>#hashtag stays</p>";
const CLEAN_MD = "## Scope\n\nThis notice applies.\n";
const CLEAN_HTML = "<h2>Scope</h2>\n<p>This notice applies.</p>";

const rows = () => sql()<{ key: string; language: string; markdown: string; html: string; updatedAt: Date }[]>`
  select key, language, markdown, html, updated_at from platform_legal_texts where key in ('imprint', 'disclaimer') order by key, language`;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await sql()`delete from platform_legal_texts where key in ('imprint', 'disclaimer')`;
  await ctx.close();
});

describe("own legal texts without empty headings (migration 0394)", () => {
  it("removes empty headings in Markdown and HTML, keeps everything else", async () => {
    await sql()`delete from platform_legal_texts where key in ('imprint', 'disclaimer')`;
    await sql()`insert into platform_legal_texts (key, language, title, markdown, html, updated_at) values
      ('imprint', 'en', 'Imprint', ${IMPRINT_MD}, ${IMPRINT_HTML}, now() - interval '3 days'),
      ('imprint', 'de', 'Impressum', ${IMPRINT_MD.replace("Contact", "Kontakt")}, ${IMPRINT_HTML.replace("Contact", "Kontakt")}, now() - interval '3 days'),
      ('disclaimer', 'en', 'Disclaimer', ${CLEAN_MD}, ${CLEAN_HTML}, now() - interval '3 days')`;
    const before = await rows();
    await sql().unsafe(migration);
    const after = await rows();

    const en = after.find((r) => r.key === "imprint" && r.language === "en")!;
    expect(en.markdown).toBe(
      "\n**{company}**  \n6 Example Street\n\n\nVAT number: EE1\n\n## Contact\n\nEmail: {email}\n\n#hashtag stays\n",
    );
    expect(en.html).toBe(
      "<p><strong>{company}</strong><br />6 Example Street</p>\n<p>VAT number: EE1</p>\n<h2>Contact</h2>\n<p>Email: {email}</p>\n<p>#hashtag stays</p>",
    );
    const de = after.find((r) => r.key === "imprint" && r.language === "de")!;
    expect(de.html).not.toMatch(/<h[2-4]>\s*<\/h[2-4]>/);
    expect(de.html).toContain("<h2>Kontakt</h2>");
    expect(de.markdown).not.toMatch(/^#{1,6}[ \t]*$/m);
    for (const r of after.filter((x) => x.key === "imprint"))
      expect(r.updatedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);

    const clean = after.find((r) => r.key === "disclaimer")!;
    const cleanBefore = before.find((r) => r.key === "disclaimer")!;
    expect(clean.markdown).toBe(CLEAN_MD);
    expect(clean.html).toBe(CLEAN_HTML);
    expect(clean.updatedAt.getTime()).toBe(cleanBefore.updatedAt.getTime());
  });

  it("changes nothing when it runs again", async () => {
    const once = await rows();
    await sql().unsafe(migration);
    const twice = await rows();
    expect(twice).toEqual(once);
  });
});
