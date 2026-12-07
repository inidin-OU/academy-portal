import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KnowledgeApiKind } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { DEFAULT_API_URLS, KnowledgeApis } from "../src/commons/apis.js";
import { createTestApp, type TestContext } from "./helpers.js";

/** Wikipedia, federal law and CISA's catalogue as a local server answers them; it counts what was asked. */
let site: Server;
let ctx: TestContext;
const asked: string[] = [];
const base = () => `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

const ARTICLE = `<html><body><h1>Datenschutz-Grundverordnung</h1><p>Die Datenschutz-Grundverordnung ist eine Verordnung der Europäischen Union, mit der die Regeln zur Verarbeitung personenbezogener Daten EU-weit vereinheitlicht werden.</p><p>Sie gilt seit dem 25. Mai 2018 unmittelbar in allen Mitgliedstaaten der Europäischen Union.</p></body></html>`;

beforeAll(async () => {
  site = createServer((req, res) => {
    const url = req.url ?? "";
    asked.push(url.split("?")[0]!);
    const json = (body: unknown) => (
      res.writeHead(200, { "content-type": "application/json" }),
      res.end(JSON.stringify(body))
    );
    if (url.startsWith("/w/rest.php/v1/search/page"))
      return json({ pages: [{ key: "Datenschutz-Grundverordnung", title: "Datenschutz-Grundverordnung" }] });
    if (url.startsWith("/w/rest.php/v1/page/Datenschutz-Grundverordnung/html"))
      return (res.writeHead(200, { "content-type": "text/html" }), res.end(ARTICLE));
    if (url === "/gii-toc.xml") {
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(
        `<?xml version="1.0"?><items><item><title>Bundesdatenschutzgesetz</title><link>http://www.gesetze-im-internet.de/bdsg_2018/xml.zip</link></item><item><title>Gesetz über den Datenschutz bei Telemedien</title><link>http://www.gesetze-im-internet.de/ttdsg/xml.zip</link></item><item><title>Straßenverkehrs-Ordnung</title><link>http://www.gesetze-im-internet.de/stvo_2013/xml.zip</link></item></items>`,
      );
    }
    if (url === "/bdsg_2018/" || url === "/ttdsg/")
      return (res.writeHead(200, { "content-type": "text/html" }), res.end(`<a href="BJNR209710017.html">HTML</a>`));
    if (url === "/kev.json")
      return json({
        vulnerabilities: [
          {
            cveID: "CVE-2021-26855",
            vendorProject: "Microsoft",
            product: "Exchange Server",
            vulnerabilityName: "Microsoft Exchange Server Remote Code Execution",
            shortDescription: "Server-side request forgery.",
            requiredAction: "Apply updates.",
            dateAdded: "2021-11-03",
          },
          {
            cveID: "CVE-2014-0160",
            vendorProject: "OpenSSL",
            product: "OpenSSL",
            vulnerabilityName: "OpenSSL Information Disclosure",
            shortDescription: "Heartbleed.",
            requiredAction: "Apply updates.",
            dateAdded: "2022-05-04",
          },
        ],
      });
    // Google's Developer Knowledge API, with its key in the header (ADR 0172).
    if (url.startsWith("/v1/documents:searchDocumentChunks")) {
      if (req.headers["x-goog-api-key"] !== "google-test-key") return (res.writeHead(403), res.end());
      return json({
        results: [
          { parent: "documents/docs.example/storage/buckets", id: "1" },
          { parent: "documents/docs.example/storage/buckets", id: "2" },
        ],
      });
    }
    if (url === "/v1/documents/docs.example/storage/buckets") {
      if (req.headers["x-goog-api-key"] !== "google-test-key") return (res.writeHead(403), res.end());
      return json({
        name: "documents/docs.example/storage/buckets",
        uri: `${base()}/gdoc/buckets`,
        title: "Create buckets",
        content:
          "# Create buckets\n\nA bucket is a container for objects. Its name must be unique across the whole namespace of the service.",
      });
    }
    // Microsoft Learn's MCP server: a session, its tools, answers as an event stream.
    if (url === "/mcp" && req.method === "POST") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const msg = JSON.parse(raw) as {
          id?: number;
          method: string;
          params?: { name?: string; arguments?: { url?: string } };
        };
        if (msg.method !== "initialize" && req.headers["mcp-session-id"] !== "session-1")
          return (res.writeHead(400), res.end());
        if (msg.id === undefined) return (res.writeHead(202), res.end());
        const results = [
          { title: "Free article", content: "…", contentUrl: `${base()}/learn/free#section` },
          { title: "Closed article", content: "…", contentUrl: `${base()}/learn/closed` },
        ];
        const result =
          msg.method === "initialize"
            ? {
                protocolVersion: "2025-06-18",
                capabilities: { tools: {} },
                serverInfo: { name: "learn", version: "1" },
              }
            : msg.method === "tools/list"
              ? { tools: [{ name: "microsoft_docs_search" }, { name: "microsoft_docs_fetch" }] }
              : msg.params?.name === "microsoft_docs_search"
                ? { content: [{ type: "text", text: JSON.stringify({ results }) }] }
                : {
                    content: [
                      {
                        type: "text",
                        text: `# Fetched ${msg.params?.arguments?.url}\n\nAn access tier sets what storing and reading data costs, by how often it is read.`,
                      },
                    ],
                  };
        res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "session-1" });
        res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n\n`);
      });
      return;
    }
    // The articles name their source file; the public repository and its licence decide.
    const page = (repo: string) => (
      res.writeHead(200, { "content-type": "text/html" }),
      res.end(
        `<html><head><meta name="original_content_git_url" content="https://github.com/MicrosoftDocs/${repo}-pr/blob/live/articles/a.md" /></head><body></body></html>`,
      )
    );
    if (url === "/learn/free") return page("azure-docs");
    if (url === "/learn/closed") return page("closed-docs");
    if (url === "/repos/MicrosoftDocs/azure-docs/license") return json({ license: { spdx_id: "CC-BY-4.0" } });
    if (url === "/MicrosoftDocs/azure-docs/HEAD/articles/a.md") return (res.writeHead(200), res.end());
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const cfg = loadConfig();
  ctx = await createTestApp({
    ai: { ...cfg.ai, fallback: null },
    commons: { ...cfg.commons, workers: 0 },
  });
}, 60_000);
afterAll(async () => {
  await ctx.services.sql`delete from commons_api_sources`;
  await ctx.close();
  site.close();
});

/** A source switched on or off, written the way the admin console writes it: a key sealed with the platform key. */
async function source(
  kind: KnowledgeApiKind,
  enabled: boolean,
  opts: { apiKey?: string; contact?: string; perMinute?: number } = {},
) {
  const key = opts.apiKey ? ctx.services.kms.sealSecret(opts.apiKey) : null;
  await ctx.services.sql`
    insert into commons_api_sources (kind, enabled, api_key, contact, settings)
    values (${kind}, ${enabled}, ${key}, ${opts.contact ?? null}, ${ctx.services.sql.json(opts.perMinute ? { perMinute: opts.perMinute } : {})})
    on conflict (kind) do update set enabled = excluded.enabled, api_key = excluded.api_key, contact = excluded.contact, settings = excluded.settings, updated_at = now()
  `;
}

describe("knowledge sources by API (ADR 0168)", () => {
  it("asks the switched-on sources for the run's field and language, and their texts aren't fetched again", async () => {
    for (const kind of ["wikipedia", "gesetze", "cisa_kev"] as const)
      await source(kind, true, { contact: "team@academy.test", perMinute: 600 });
    const apis = new KnowledgeApis({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      urls: { ...DEFAULT_API_URLS, wikipedia: () => base(), gesetze: base(), cisaKev: `${base()}/kev.json` },
    });

    // A law course: Wikipedia and federal law; CISA's catalogue serves security and technology only.
    const law = await apis.search("Datenschutz Bundesdatenschutzgesetz", { domain: "law", language: "de" });
    // Laws by how many of the query's words their title has.
    expect(law.map((h) => h.url)).toEqual([
      `${base()}/wiki/Datenschutz-Grundverordnung`,
      `${base()}/bdsg_2018/BJNR209710017.html`,
      `${base()}/ttdsg/BJNR209710017.html`,
    ]);
    expect(law[0]).toMatchObject({ title: "Datenschutz-Grundverordnung", license: "cc_by_sa", trust: "general" });
    expect(law[0]!.markdown).toContain("personenbezogener Daten");
    expect(law[1]).toMatchObject({ title: "Bundesdatenschutzgesetz", license: "official_work", trust: "official" });
    expect(law[1]!.markdown).toBeUndefined();
    expect(asked).not.toContain("/kev.json");

    // A security course in English: Wikipedia in its first language that fits, and the catalogue's matching entries.
    const security = await apis.search("Microsoft Exchange vulnerability", { domain: "security", language: "en" });
    expect(security.find((h) => h.title.startsWith("CVE-2021-26855"))).toMatchObject({
      license: "cc0",
      trust: "official",
    });
    expect(security.some((h) => h.title.startsWith("CVE-2014-0160"))).toBe(false);

    // The store reads a text a source gave from what it was given, not from the site.
    const store = ctx.services.commons.store;
    store.remember(law);
    const before = asked.length;
    const read = await store.readOnce(law[0]!.url, { language: "de" });
    expect(asked.length).toBe(before);
    expect(read).toMatchObject({ license: "cc_by_sa", title: "Datenschutz-Grundverordnung" });
    expect(read!.passages.map((p) => p.text).join(" ")).toContain("25. Mai 2018");
  });

  it("takes vendors' developer documentation: Google's by key, Microsoft Learn's by MCP and only under CC BY (ADR 0172)", async () => {
    for (const kind of ["wikipedia", "gesetze", "cisa_kev"] as const) await source(kind, false);
    await source("google_devknowledge", true, { apiKey: "google-test-key", perMinute: 600 });
    await source("microsoft_learn", true, { perMinute: 600 });
    const apis = new KnowledgeApis({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      urls: {
        ...DEFAULT_API_URLS,
        googleKnowledge: base(),
        learnMcp: `${base()}/mcp`,
        githubApi: base(),
        githubRaw: base(),
      },
    });
    const hits = await apis.search("storage access tiers buckets", { domain: "tech", language: "de" });
    // Google: each document once, with its whole Markdown.
    expect(hits.filter((h) => h.url === `${base()}/gdoc/buckets`)).toHaveLength(1);
    expect(hits.find((h) => h.url === `${base()}/gdoc/buckets`)).toMatchObject({
      title: "Create buckets",
      license: "cc_by",
      trust: "official",
    });
    // Learn: the article in the public CC BY repository, fetched through the MCP server; the other one is left out.
    expect(hits.find((h) => h.url === `${base()}/learn/free`)).toMatchObject({
      title: "Free article",
      license: "cc_by",
      trust: "official",
      markdown: expect.stringContaining(`# Fetched ${base()}/learn/free`),
    });
    expect(hits.some((h) => h.url.includes("/learn/closed"))).toBe(false);
    // Outside their fields they aren't asked.
    expect(await apis.search("Kündigungsfrist Arbeitsvertrag", { domain: "law", language: "de" })).toEqual([]);
  });
});
