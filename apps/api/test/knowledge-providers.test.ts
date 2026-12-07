import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SaveKnowledgeProviderRequest, type AuthResponse, type KnowledgeProviderView } from "@academy/contracts";
import { hitsOf, KnowledgeProviders, pick } from "../src/commons/providers.js";
import type { JobRow } from "../src/kits/factory.js";
import type { ResearchTools } from "../src/kits/research.js";
import { scoutSources } from "../src/kits/scout.js";
import { bearer, createTestApp, platformKnowledgeProvider, signup, type TestContext } from "./helpers.js";

/**
 * Knowledge providers by API (ADR 0232): the platform's and each organisation's own, kept apart; the
 * key sealed and never shown; REST and MCP searches mapped to results; each call counted against the
 * month's cap; the source agent lets their results in by contract, with the contract's rights.
 */

let ctx: TestContext;
let org: AuthResponse;
let other: AuthResponse;
const tag = randomBytes(3).toString("hex");
const SECRET = "Bearer test-key-123";

const rest = (name: string) => ({
  name,
  protocol: "rest",
  endpoint: `https://api-${tag}.example.com/search`,
  authHeader: "Authorization",
  secret: SECRET,
  rest: {
    method: "GET",
    queryParam: "q",
    params: { lang: "de" },
    resultsPath: "data.items",
    titlePath: "title",
    urlPath: "link",
    textPath: "body",
  },
  rights: "Use for internal training, also commercially, with the source named.",
  duties: ["Name the publisher and the article."],
  costPerCall: 0.01,
  enabled: true,
});

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
  other = await signup(ctx.app);
});
afterAll(async () => {
  await ctx.services.sql`delete from platform.knowledge_providers where endpoint like ${`%${tag}%`}`;
  await ctx.services.sql`delete from knowledge_providers where endpoint like ${`%${tag}%`}`;
  await ctx.services.sql`delete from kit_sources where url like ${`%${tag}%`}`;
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

/** A provider's answers, as a fake fetch gives them (no network in tests). */
function fakeFetch(seen: { url: string; headers: Record<string, string>; body?: string }[]) {
  return (async (input: string | URL, init: { headers?: Record<string, string>; body?: string } = {}) => {
    const url = String(input);
    seen.push({ url, headers: init.headers ?? {}, body: init.body });
    if (url.includes("/search")) {
      return new Response(
        JSON.stringify({
          data: {
            items: [
              {
                title: "PICTURE-Klausel",
                link: `https://news-${tag}.example.com/a/1`,
                body: "PIC 9 steht für eine Ziffer.",
              },
              { title: "ohne Adresse", body: "x" },
            ],
          },
        }),
        {
          headers: { "content-type": "application/json" },
        },
      );
    }
    const rpc = JSON.parse(init.body ?? "{}") as { id?: number; method: string; params?: { name?: string } };
    const answer = (result: unknown) =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }), {
        headers: { "content-type": "application/json", "mcp-session-id": "s1" },
      });
    if (rpc.method === "initialize") return answer({ capabilities: {} });
    if (rpc.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (rpc.params?.name === "search_docs")
      return answer({
        content: [
          {
            type: "text",
            text: JSON.stringify([{ title: "Handbuch", url: `https://docs-${tag}.example.com/h`, content: "kurz" }]),
          },
        ],
      });
    if (rpc.params?.name === "fetch_doc")
      return answer({ content: [{ type: "text", text: "Der ganze Text des Handbuchs." }] });
    return answer({ content: [] });
  }) as never;
}

describe("knowledge providers by API (ADR 0232)", () => {
  it("reads results and their fields by dot path", () => {
    expect(pick({ a: { b: [{ c: 1 }] } }, "a.b.0.c")).toBe(1);
    expect(pick([1], "")).toEqual([1]);
    expect(
      hitsOf(
        {
          r: [
            { t: "T", u: "https://x.example/1", x: "text" },
            { t: "no address", x: "y" },
          ],
        },
        { resultsPath: "r", titlePath: "t", urlPath: "u", textPath: "x" },
      ),
    ).toEqual([{ url: "https://x.example/1", title: "T", text: "text" }]);
  });

  it("keeps the platform's and each organisation's providers apart, and never shows a key", async () => {
    // The platform's own provider (the admin console keeps them).
    const providers = ctx.services.commons.providers;
    const made = await platformKnowledgeProvider(
      ctx,
      SaveKnowledgeProviderRequest.parse(rest("Fachverlag (Plattform)")),
    );
    expect(made).toMatchObject({ hasSecret: true, enabled: true, rest: { resultsPath: "data.items" } });
    expect(JSON.stringify(made)).not.toContain("test-key-123");
    // Changed without a key: the key stays.
    const { secret: _drop, ...noKey } = rest("Fachverlag (Plattform)");
    expect(
      await platformKnowledgeProvider(ctx, SaveKnowledgeProviderRequest.parse({ ...noKey, enabled: false }), made.id),
    ).toMatchObject({ hasSecret: true, enabled: false });

    const o = await call(org.token, "POST", "/v1/admin/knowledge-providers", rest("Fachverlag (Organisation)"));
    expect(o.statusCode).toBe(201);
    const mine = o.json().provider as KnowledgeProviderView;
    expect(
      (await call(org.token, "GET", "/v1/admin/knowledge-providers"))
        .json()
        .providers.map((x: KnowledgeProviderView) => x.id),
    ).toEqual([mine.id]);
    expect((await call(other.token, "GET", "/v1/admin/knowledge-providers")).json().providers).toEqual([]);
    expect((await call(other.token, "DELETE", `/v1/admin/knowledge-providers/${mine.id}`)).statusCode).toBe(404);
    const listed = await providers.list(null);
    expect(listed.some((x) => x.id === mine.id)).toBe(false);
    expect(listed.some((x) => x.id === made.id)).toBe(true);
    // An organisation can't reach the platform's.
    expect((await call(org.token, "DELETE", `/v1/admin/knowledge-providers/${made.id}`)).statusCode).toBe(404);
    expect((await call(org.token, "DELETE", `/v1/admin/knowledge-providers/${mine.id}`)).statusCode).toBe(204);
  });

  it("asks a REST provider with its key, maps the answer, and stops at the month's cap", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const providers = new KnowledgeProviders({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      keyring: ctx.services.keyring,
      fetch: fakeFetch(seen),
    });
    const made = await platformKnowledgeProvider(
      ctx,
      SaveKnowledgeProviderRequest.parse({ ...rest("Capped"), monthlyEur: 0.01 }),
    );
    const hits = (await providers.search(null, "PIC 9", "de")).filter((h) => h.provider.id === made.id);
    expect(hits).toEqual([
      {
        url: `https://news-${tag}.example.com/a/1`,
        title: "PICTURE-Klausel",
        text: "PIC 9 steht für eine Ziffer.",
        provider: expect.objectContaining({ name: "Capped", duties: ["Name the publisher and the article."] }),
      },
    ]);
    const asked = seen.find((s) => s.url.includes(`api-${tag}`))!;
    expect(asked.headers.Authorization).toBe(SECRET);
    expect(new URL(asked.url).searchParams.get("q")).toBe("PIC 9");
    expect(new URL(asked.url).searchParams.get("lang")).toBe("de");
    expect((await providers.list(null)).find((p) => p.id === made.id)).toMatchObject({ calls: 1, spentEur: 0.01 });
    // The month's cap is reached: not asked again.
    expect((await providers.search(null, "PIC 9", "de")).filter((h) => h.provider.id === made.id)).toEqual([]);
    await ctx.services.sql`delete from platform.knowledge_providers where id = ${made.id}`;
  });

  it("asks an MCP server's search tool and fetches each result's full text", async () => {
    const providers = new KnowledgeProviders({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      keyring: ctx.services.keyring,
      fetch: fakeFetch([]),
    });
    const made = await platformKnowledgeProvider(
      ctx,
      SaveKnowledgeProviderRequest.parse({
        name: "Docs MCP",
        protocol: "mcp",
        endpoint: `https://mcp-${tag}.example.com/mcp`,
        mcp: {
          searchTool: "search_docs",
          queryArg: "query",
          fetchTool: "fetch_doc",
          urlArg: "url",
          resultsPath: "",
          titlePath: "title",
          urlPath: "url",
          textPath: "content",
        },
        rights: "Internal training.",
        duties: [],
        enabled: true,
        costPerCall: 0,
      }),
    );
    const test = await providers.test(null, made.id, "Handbuch");
    expect(test).toEqual({
      ok: true,
      error: null,
      hits: [
        { title: "Handbuch", url: `https://docs-${tag}.example.com/h`, chars: "Der ganze Text des Handbuchs.".length },
      ],
    });
    await ctx.services.sql`delete from platform.knowledge_providers where id = ${made.id}`;
  });

  it("lets the source agent take a provider's results in by contract, with its rights and duties", async () => {
    const sql = ctx.services.sql;
    const [topic] = await sql<
      { id: string }[]
    >`insert into kit_topics (key, title, language) values (${`prov-${tag}`}, 'COBOL', 'de') returning id`;
    const [row] = await sql<
      { id: string }[]
    >`insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status) values (${topic!.id}, 'plan', 'understand', '{}'::jsonb, 1, false, 'running') returning id`;
    const job = {
      id: row!.id,
      topicId: topic!.id,
      blockId: null,
      blockKey: null,
      versionId: null,
      kind: "plan",
      status: "running",
      stage: "understand",
      state: {},
      stepwise: false,
      costEur: "0",
      costCapEur: "1",
      attempts: 0,
    } as JobRow;
    const url = `https://news-${tag}.example.com/a/2`;
    const t = {
      sql,
      ask: () => Promise.reject(new Error("no model call expected")),
      note: () => Promise.resolve(),
      search: null,
      read: () => Promise.resolve(null),
      spend: () => Promise.resolve(),
      providers: () =>
        Promise.resolve([
          {
            url,
            title: "Artikel",
            provider: {
              name: "Fachverlag",
              rights: "Training use.",
              duties: ["Name the publisher."],
              cautions: null,
              termsUrl: null,
              trust: "expert",
            },
          },
        ]),
    } as unknown as ResearchTools;
    expect(await scoutSources(t, job, "understand", { question: "Was ist PIC 9?", why: "x" }, "de")).toEqual([url]);
    const [src] = await sql<
      { approval: string; basis: string; rights: string; duties: string[]; trust: string }[]
    >`select approval, basis, rights, duties, trust from kit_sources where url = ${url}`;
    expect(src).toEqual({
      approval: "contract",
      basis: "contract: Fachverlag",
      rights: "Training use.",
      duties: ["Name the publisher."],
      trust: "expert",
    });
    await sql`delete from kit_jobs where topic_id = ${topic!.id}`;
    await sql`delete from kit_topics where id = ${topic!.id}`;
  });
});
