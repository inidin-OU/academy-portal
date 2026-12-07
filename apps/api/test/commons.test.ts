import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEARCH_DEFAULT_PRICES } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { searchSpent } from "../src/commons/search.js";
import { CommonsStore } from "../src/commons/store.js";
import { withTenant } from "../src/db/client.js";
import { EmbeddingsResolver } from "../src/integrations/embeddings.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** Queries each search server answered. */
const asked: { vendor: string; q: string }[] = [];

/** A search API: Mojeek's or Brave's shape, the key it wants, and what it finds. */
function searchServer(vendor: "mojeek" | "brave", key: string, results: { url: string; title: string }[]): Server {
  return createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const json = (v: unknown, status = 200) => (
      res.writeHead(status, { "content-type": "application/json" }),
      res.end(JSON.stringify(v))
    );
    if (vendor === "mojeek") {
      if (u.searchParams.get("api_key") !== key) return json({ response: { status: "ERROR: Invalid API key" } });
      asked.push({ vendor, q: u.searchParams.get("q") ?? "" });
      return json({
        response: {
          status: "OK",
          results: results.map((r) => ({ url: r.url, title: r.title, desc: `About ${r.title}`, pdate: 1767225600 })),
        },
      });
    }
    if (req.headers["x-subscription-token"] !== key)
      return json({ type: "ErrorResponse", error: { detail: "invalid token" } }, 401);
    asked.push({ vendor, q: u.searchParams.get("q") ?? "" });
    json({
      web: {
        results: results.map((r) => ({
          url: r.url,
          title: r.title,
          description: `About ${r.title}`,
          page_age: "2026-02-01T00:00:00",
        })),
      },
    });
  });
}

/** A website: robots.txt and tdmrep.json, a page under CC BY, a copyrighted one and pages that refuse mining. */
function website(): Server {
  return createServer((req, res) => {
    const path = req.url ?? "/";
    const html = (body: string, headers: Record<string, string> = {}) => (
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers }),
      res.end(body)
    );
    if (path === "/robots.txt")
      return (res.writeHead(200, { "content-type": "text/plain" }), res.end("User-agent: *\nDisallow: /closed/\n"));
    if (path === "/.well-known/tdmrep.json")
      return (
        res.writeHead(200, { "content-type": "application/json" }),
        res.end(JSON.stringify([{ location: "/books/*", "tdm-reservation": 1 }]))
      );
    if (path === "/free")
      return html(`<html lang="en"><head><title>Cloud service models</title><link rel="license" href="https://creativecommons.org/licenses/by/4.0/"></head>
        <body><main><h1>Service models</h1><p>Infrastructure as a service gives consumers processing, storage and networks to run arbitrary software on them.</p>
        <h2>Platform</h2><p>Platform as a service lets consumers deploy their own applications onto the cloud infrastructure with the provider's tools.</p></main></body></html>`);
    if (path === "/copyrighted")
      return html(
        `<html><head><title>A blog</title></head><body><main><p>Software as a service runs the provider's applications on a cloud infrastructure for the consumer.</p></main></body></html>`,
      );
    if (path === "/meta-reserved")
      return html(
        `<html><head><meta name="tdm-reservation" content="1"><title>Mine not</title></head><body><p>Reserved text that must not be read at all here.</p></body></html>`,
      );
    if (path === "/noai")
      return html("<p>A page that says noai in its header, long enough to be a passage.</p>", {
        "x-robots-tag": "noai",
      });
    if (path === "/books/one" || path === "/closed/page") return html("<p>Should never be read.</p>");
    // Like the EU's Publications Office: no language asked for, no answer.
    if (path === "/law") {
      if (!req.headers["accept-language"]?.startsWith("de")) return (res.writeHead(400), res.end());
      return html(
        `<html lang="de"><head><title>Verordnung</title></head><body><p>Artikel 4 verlangt Maßnahmen zur Förderung der KI-Kompetenz des Personals.</p></body></html>`,
      );
    }
    res.writeHead(404).end();
  });
}

let mojeek: Server;
let brave: Server;
let site: Server;
let ctx: TestContext;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  site = website();
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const page = (p: string) => ({ url: `${url(site)}${p}`, title: p });
  mojeek = searchServer("mojeek", "mojeek-key-123", [page("/free")]);
  brave = searchServer("brave", "brave-key-1234", [page("/free"), page("/copyrighted")]);
  await Promise.all([mojeek, brave].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  const base = loadConfig();
  ctx = await createTestApp({
    ai: { ...base.ai, fallback: null },
    commons: {
      ...base.commons,
      search: { mojeekUrl: url(mojeek), braveUrl: url(brave) },
      fetch: { ...base.commons.fetch, allowPrivate: true },
    },
  });
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform settings or knowledge base.
  await ctx.services.sql`delete from search_connections where tenant_id is null`;
  await ctx.services.sql`delete from kit_sources where host in ('trusted-register.example', 'other-register.example')`;
  await ctx.services.sql`delete from commons_trust_list where host = 'trusted-register.example'`;
  await ctx.close();
  for (const s of [mojeek, brave, site]) s.close();
});

/** A search account of the platform, written the way the admin console writes it: the key sealed with the platform key. */
async function searchAccount(
  vendor: "mojeek" | "brave",
  apiKey: string,
  position: number,
  pricePer1000?: number,
): Promise<string> {
  const [row] = await ctx.services.sql<{ id: string }[]>`
    insert into search_connections (tenant_id, vendor, name, api_key, key_hint, position, price_per_1000, checked_at)
    values (null, ${vendor}, ${vendor}, ${ctx.services.kms.sealSecret(apiKey).toString("base64")}, ${apiKey.slice(-4)}, ${position},
            ${pricePer1000 ?? SEARCH_DEFAULT_PRICES[vendor]}, now())
    returning id
  `;
  return row!.id;
}

describe("web search for the knowledge base", () => {
  it("asks the accounts in their order, the next when the first finds too little, with costs", async () => {
    const search = ctx.services.commons.search;
    await ctx.services.sql`delete from search_connections where tenant_id is null`;
    expect(await search.available()).toBe(false);
    const m = await searchAccount("mojeek", "mojeek-key-123", 0, 4); // Synthetic provider price.
    const b = await searchAccount("brave", "brave-key-1234", 1, 5);
    expect(await search.available()).toBe(true);

    // Mojeek finds one page; asked for three, Brave is asked too, and the results are joined.
    asked.length = 0;
    const found = await search.search("cloud service models", { enough: 3 });
    expect(asked.map((a) => a.vendor)).toEqual(["mojeek", "brave"]);
    expect(found.hits.map((h) => h.title)).toEqual(["/free", "/copyrighted"]);
    expect(found).toMatchObject({ vendor: "mojeek", queries: 2 });
    expect(found.costEur).toBeCloseTo(0.004 + 0.005, 6);
    const spent = await searchSpent(ctx.services.sql);
    expect([spent.get(m)?.queries, spent.get(b)?.queries]).toEqual([1, 1]);

    // Over its budget, Mojeek steps back; the order can change.
    await ctx.services.sql`update search_connections set monthly_budget_eur = 0 where id = ${m}`;
    asked.length = 0;
    await search.search("cloud", { enough: 1 });
    expect(asked.map((a) => a.vendor)).toEqual(["brave"]);
    await ctx.services
      .sql`update search_connections set monthly_budget_eur = null, position = case when id = ${b} then 0 else 1 end where tenant_id is null`;
    asked.length = 0;
    const tried = await search.search("cloud", { count: 10, enough: 1 });
    expect(asked.map((a) => a.vendor)).toEqual(["brave"]);
    expect(tried).toMatchObject({ vendor: "brave", hits: [{ title: "/free" }, { title: "/copyrighted" }] });
  });
});

describe("the knowledge base", () => {
  const read = (path: string) => ctx.services.commons.store.readOnce(`${url(site)}${path}`, { language: null });

  it("reads pages for the work at hand with their licence, keeps nothing of them, and never reads what is reserved (ADR 0233, 0253)", async () => {
    const sources = async () =>
      Number((await ctx.services.sql<{ n: string }[]>`select count(*) as n from kit_sources`)[0]!.n);
    const before = await sources();
    const free = await read("/free");
    expect(free).toMatchObject({ license: "cc_by", title: "Cloud service models", trust: "general" });
    expect(free!.passages.length).toBeGreaterThan(0);
    // A copyrighted page: read for understanding; a course takes nothing of it but facts in its own words.
    expect(await read("/copyrighted")).toMatchObject({ license: "unknown" });

    // Reserved by tdmrep.json, a meta tag or a header, refused by robots.txt or missing: not read.
    for (const path of ["/books/one", "/meta-reserved", "/noai", "/closed/page", "/missing"])
      expect(await read(path), path).toBeNull();
    // Nothing of any page is entered anywhere.
    expect(await sources()).toBe(before);
  });

  it("reads only public addresses outside tests", async () => {
    const store = new CommonsStore({
      sql: ctx.services.sql,
      embeddings: new EmbeddingsResolver({ router: ctx.services.aiRouter }),
      docling: null,
      log: { warn: () => undefined },
      limits: { timeoutMs: 5000, maxBytes: 1024 * 1024, allowPrivate: false },
    });
    expect(await store.readOnce(`${url(site)}/free?private=1`)).toBeNull();
  });

  it("ranks the register's sources by the trusted sites, their licence untouched (ADR 0258)", async () => {
    await ctx.services.sql`
      insert into kit_sources (url, host, title, trust, license, use, status, approval)
      values ('https://docs.trusted-register.example/guide', 'docs.trusted-register.example', 'Guide', 'general', 'cc_by', 'attribution', 'ok', 'check'),
             ('https://other-register.example/page', 'other-register.example', 'Other', 'general', 'cc_by', 'attribution', 'ok', 'check')
    `;
    const trustOf = async (host: string) =>
      (
        await ctx.services.sql<
          { trust: string; license: string }[]
        >`select trust, license from kit_sources where host = ${host}`
      )[0];

    // The trusted sites as the admin console keeps them; the register is ranked again by them.
    await ctx.services
      .sql`insert into commons_trust_list (host, trust, license) values ('trusted-register.example', 'official', 'copyrighted')`;
    await ctx.services.commons.store.reclassify(["trusted-register.example"]);
    expect(await trustOf("docs.trusted-register.example")).toEqual({ trust: "official", license: "cc_by" });
    expect(await trustOf("other-register.example")).toEqual({ trust: "general", license: "cc_by" });

    await ctx.services.sql`delete from commons_trust_list where host = 'trusted-register.example'`;
    await ctx.services.commons.store.reclassify(["trusted-register.example"]);
    expect(await trustOf("docs.trusted-register.example")).toEqual({ trust: "general", license: "cc_by" });
  });

  it("is out of reach of organisations", async () => {
    const owner = await signup(ctx.app);
    const [t] = await ctx.services.sql<{ tenantId: string }[]>`select tenant_id from users where id = ${owner.user.id}`;
    await expect(
      withTenant(ctx.services.sql, { tenantId: t!.tenantId }, (tx) => tx`select count(*) from commons_trust_list`),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
