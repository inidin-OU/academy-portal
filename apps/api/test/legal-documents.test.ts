import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutCommit, sourceCode } from "../src/modules/legal/routes.js";
import { premiumSettings, termlyTerms } from "../src/premium/subscriptions.js";
import { createTestApp, type TestContext } from "./helpers.js";

let ctx: TestContext;
const IP = "198.51.100.81";
const ID = "0f8c5b4e-1a2b-4c3d-9e8f-123456789abc";
const call = (method: "GET", url: string) => ctx.app.inject({ method, url, remoteAddress: IP });
/** Links a Termly policy as the admin console does: the row, with the policy's id (ADR 0094). */
const link = async (key: string, id: string | null) => {
  if (!id) await ctx.services.sql`delete from legal_documents where key = ${key}`;
  else
    await ctx.services
      .sql`insert into legal_documents (key, termly_id) values (${key}, ${id}) on conflict (key) do update set termly_id = excluded.termly_id, updated_at = now()`;
};

beforeAll(async () => {
  ctx = await createTestApp();
}, 60000);
afterAll(async () => {
  // Other suites share the database: leave no published documents behind.
  if (!ctx) return;
  await ctx.services.sql`delete from legal_documents`;
  await ctx.close();
});

describe("legal texts from Termly", () => {
  it("shows the Termly policies the platform linked", async () => {
    // Other tests leave their own settings in the shared database.
    await ctx.services.sql`delete from legal_documents`;
    await ctx.services.sql`update premium_settings set terms_url = null`;
    expect((await call("GET", "/v1/legal")).json()).toEqual({ documents: {} });
    await link("terms", ID);
    await link("sales", ID);
    expect((await call("GET", "/v1/legal")).json()).toEqual({ documents: { terms: ID, sales: ID } });
    // The sales terms stand in for Premium's terms while no own address is set.
    expect(await termlyTerms(ctx.services.sql)).toBe(true);
    expect((await premiumSettings(ctx.services.sql, ctx.config)).termsUrl).toBe(`${ctx.config.webUrl}/legal/sales`);
    // A removed document is gone; others stay.
    await link("terms", null);
    expect((await call("GET", "/v1/legal")).json()).toEqual({ documents: { sales: ID } });
  });

  it("shows the imprint too (ADR 0243)", async () => {
    await link("imprint", ID);
    expect((await call("GET", "/v1/legal")).json().documents).toMatchObject({ imprint: ID });
    await link("imprint", null);
    expect((await call("GET", "/v1/legal")).json().documents.imprint).toBeUndefined();
  });

  it("serves the newest text the console fetched, for the pages' server side (ADR 0275)", async () => {
    const other = "1f8c5b4e-1a2b-4c3d-9e8f-123456789abc";
    await ctx.services.sql`delete from legal_document_texts where termly_id in (${ID}, ${other})`;
    // Not linked, or no document of the portal's: nothing.
    await link("cookies", null);
    expect((await call("GET", "/v1/legal/cookies/text")).statusCode).toBe(404);
    expect((await call("GET", "/v1/legal/nonsense/text")).statusCode).toBe(404);
    // Linked but not fetched yet: the page falls back to Termly's viewer.
    await link("cookies", ID);
    expect((await call("GET", "/v1/legal/cookies/text")).json()).toEqual({
      doc: "cookies",
      source: "termly",
      termlyId: ID,
      sourceUrl: `https://app.termly.io/policy-viewer/policy.html?policyUUID=${ID}`,
      sync: true,
      text: null,
    });
    // Kept as last fetched (ADR 0280): the same text, and the page knows.
    await ctx.services.sql`update legal_documents set sync = false where key = 'cookies'`;
    expect((await call("GET", "/v1/legal/cookies/text")).json().sync).toBe(false);
    await ctx.services.sql`update legal_documents set sync = true where key = 'cookies'`;
    const keep = (id: string, html: string, hash: string, checked: string) => ctx.services.sql`
      insert into legal_document_texts (termly_id, locale, locales, name, document_version, released_at, html, content_hash, fetched_at, checked_at)
      values (${id}, 'en', ${["de", "en"]}, 'Cookie Policy', 2, '2026-11-06T08:30:11Z', ${html}, ${hash.repeat(64)}, ${checked}, ${checked})`;
    await keep(ID, "<h2>Old</h2>", "a", "2026-11-07T10:00:00Z");
    await keep(ID, "<h2>New</h2>", "b", "2026-11-08T10:00:00Z");
    await keep(other, "<h2>Another policy</h2>", "c", "2026-11-09T10:00:00Z");
    const res = await call("GET", "/v1/legal/cookies/text");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    expect(res.json().text).toEqual({
      name: "Cookie Policy",
      locale: "en",
      locales: ["de", "en"],
      version: 2,
      releasedAt: "2026-11-06T08:30:11.000Z",
      fetchedAt: "2026-11-08T10:00:00.000Z",
      checkedAt: "2026-11-08T10:00:00.000Z",
      html: "<h2>New</h2>",
    });
    // Another policy linked: its own text, the old one kept as a record.
    await link("cookies", other);
    expect((await call("GET", "/v1/legal/cookies/text")).json().text.html).toBe("<h2>Another policy</h2>");
    expect(
      (await ctx.services.sql`select count(*)::int as n from legal_document_texts where termly_id = ${ID}`)[0]!.n,
    ).toBe(2);
    await link("cookies", null);
    await ctx.services.sql`delete from legal_document_texts where termly_id in (${ID}, ${other})`;
  });
});

describe("source of the running version (AGPLv3, ADR 0178)", () => {
  it("answers without signing in, with the licence and where the source is", async () => {
    const res = await call("GET", "/v1/source");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ licence: "AGPL-3.0-only", url: expect.stringMatching(/^https:\/\//) });
  });

  it("puts the running commit into an address made for one, and falls back to the repository without one", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";
    expect(sourceCode({ url: "https://git.example.com/you/academy/src/commit/{commit}", commit })).toEqual({
      licence: "AGPL-3.0-only",
      url: `https://git.example.com/you/academy/src/commit/${commit}`,
      commit,
    });
    expect(sourceCode({ url: "https://github.com/you/academy", commit: "ABCDEF1" }).commit).toBe("abcdef1");
  });

  it("reads the running commit from the checkout's files when git itself won't answer", () => {
    const a = "0123456789abcdef0123456789abcdef01234567",
      b = "89abcdef0123456789abcdef0123456789abcdef";
    const repo = mkdtempSync(join(tmpdir(), "academy-checkout-"));
    mkdirSync(join(repo, ".git", "refs", "heads"), { recursive: true });
    mkdirSync(join(repo, "apps", "api"), { recursive: true });
    writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(repo, ".git", "packed-refs"), `# pack-refs with: peeled\n${b} refs/heads/main\n`);
    expect(checkoutCommit(join(repo, "apps", "api"))).toBe(b);
    writeFileSync(join(repo, ".git", "refs", "heads", "main"), a + "\n");
    expect(checkoutCommit(join(repo, "apps", "api"))).toBe(a);
    writeFileSync(join(repo, ".git", "HEAD"), b + "\n");
    expect(checkoutCommit(repo)).toBe(b);
  });
});
