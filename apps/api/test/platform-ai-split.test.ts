import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { KnowledgeProviders } from "../src/commons/providers.js";
import { keptBlockEstimate } from "../src/kits/estimate.js";
import { liveApproved } from "../src/policy/live-providers.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * The platform's AI and knowledge providers are the console's tables in `platform`, an organisation's stay the portal's
 * (ADR 0467, wave 3). Every resolver answers a scope from its own tables only, and the same whether the other scope has
 * rows or not: platform-only, organisation-only and both give the same answer for the same scope.
 */
let ctx: TestContext;
let org: AuthResponse;
let tenant: string;
let keys: AiKeys;
const tag = randomBytes(3).toString("hex");
const PLATFORM_KEY = `sk-platform-${tag}`;
const ORG_KEY = `sk-organisation-${tag}`;

const sql = () => ctx.services.sql;

beforeAll(async () => {
  ctx = await createTestApp({ ai: { ...loadConfig().ai, fallback: null } });
  org = await signup(ctx.app);
  tenant = org.user.tenantId;
  keys = ctx.services.aiRouter.keys;
}, 60_000);
afterAll(async () => {
  await wipe();
  await ctx.close();
});
beforeEach(wipe);

async function wipe() {
  for (const t of [
    "ai_task_efforts",
    "ai_task_routes",
    "ai_models",
    "ai_connections",
    "ai_scope_settings",
    "ai_cost_estimates",
    "knowledge_provider_calls",
    "knowledge_providers",
    "live_provider_approvals",
  ]) {
    await sql().unsafe(`delete from platform.${t}`);
    await sql().unsafe(`delete from public.${t} where tenant_id = '${tenant}'`);
  }
  ctx.services.aiRouter.forget(null);
  ctx.services.aiRouter.forget(tenant);
}

/** A provider with a language model and embeddings, serving the default task and the embeddings, a task effort, the switch. */
async function seed(scope: string | null, key: string, name: string) {
  const id = await inScope(sql(), scope, async (tx) => {
    const connection = await insertConnection(
      tx,
      scope,
      keys,
      { name, vendor: "openai", apiKey: key, keyHint: "sk-…", endpoint: null, monthlyBudget: 25 },
      null,
    );
    await setModel(tx, scope, connection, {
      role: "standard",
      model: "gpt-5",
      prices: { input: 1.25, output: 10, cacheRead: 0.125 },
    });
    await setModel(tx, scope, connection, {
      role: "embeddings",
      model: "text-embedding-3-small",
      prices: { input: 0.02, output: null },
    });
    await saveRoutes(tx, scope, { "chat.default": [connection], embeddings: [connection] }, true);
    await tx`insert into ${tx(scope ? "ai_task_efforts" : "platform.ai_task_efforts")} (tenant_id, purpose, effort) values (${scope}, 'chat.companion', 'high')`;
    await saveScopeSettings(tx, scope, { enabled: true }, null);
    return connection;
  });
  ctx.services.aiRouter.forget(scope);
  return id;
}

/** What the router serves a scope, as plain data. */
async function chainsOf(scope: string | null) {
  ctx.services.aiRouter.forget(scope);
  const { chains } = await ctx.services.aiRouter.chains(scope);
  return JSON.parse(JSON.stringify(chains)) as {
    enabled: boolean;
    byPurpose: Record<string, { connectionId: string; apiKey: string | null; models: { model: string }[] }[]>;
    efforts?: Record<string, string>;
  };
}
/** What a scope without a set-up serves: the platform's AI is off until switched on, an organisation's runs once it connects a model. */
const nothing = (scope: string | null) => ({ enabled: scope !== null, byPurpose: {}, efforts: {} });

describe("the AI router's chains (ai/connections.ts loadChains)", () => {
  it("serves the platform from its tables in `platform`, and nothing sits in the portal's tables for it", async () => {
    const id = await seed(null, PLATFORM_KEY, "Platform OpenAI");
    expect(await sql()`select id from platform.ai_connections`).toEqual([{ id }]);
    expect(await sql()`select 1 from public.ai_connections where id = ${id}`).toEqual([]);
    expect(await sql()`select 1 from public.ai_task_routes where connection_id = ${id}`).toEqual([]);
    const chains = await chainsOf(null);
    expect(chains.enabled).toBe(true);
    expect(chains.efforts).toEqual({ "chat.companion": "high" });
    expect(chains.byPurpose["chat.default"]).toMatchObject([
      {
        connectionId: id,
        apiKey: PLATFORM_KEY,
        models: expect.arrayContaining([expect.objectContaining({ role: "standard", model: "gpt-5" })]),
      },
    ]);
  });

  it("gives the same answer for the platform with only its own set-up, and with an organisation's beside it", async () => {
    await seed(null, PLATFORM_KEY, "Platform OpenAI");
    const alone = await chainsOf(null);
    expect(await chainsOf(tenant)).toEqual(nothing(tenant));
    await seed(tenant, ORG_KEY, "Their OpenAI");
    expect(await chainsOf(null)).toEqual(alone);
  });

  it("gives the same answer for an organisation with only its own set-up, and with the platform's beside it", async () => {
    await seed(tenant, ORG_KEY, "Their OpenAI");
    const alone = await chainsOf(tenant);
    expect(alone.enabled).toBe(true);
    expect(alone.byPurpose["chat.default"]![0]!.apiKey).toBe(ORG_KEY);
    // The platform has nothing: its chains are empty and its switch is off, whatever the organisation set up.
    expect(await chainsOf(null)).toEqual(nothing(null));
    await seed(null, PLATFORM_KEY, "Platform OpenAI");
    expect(await chainsOf(tenant)).toEqual(alone);
  });

  it("keeps two scopes' connections with the same name apart (the unique name is per table)", async () => {
    const a = await seed(null, PLATFORM_KEY, "Same name");
    const b = await seed(tenant, ORG_KEY, "Same name");
    expect(a).not.toBe(b);
    expect((await chainsOf(null)).byPurpose["chat.default"]![0]!.connectionId).toBe(a);
    expect((await chainsOf(tenant)).byPurpose["chat.default"]![0]!.connectionId).toBe(b);
  });

  it("keeps a platform provider's id usable by what names it by a plain id (a learner's voice, a usage row)", async () => {
    const id = await seed(null, PLATFORM_KEY, "Platform OpenAI");
    const [account] = await sql()<{ id: string }[]>`select id from accounts limit 1`;
    // The portal's migration 0503 dropped the keys: the platform's provider is not in `public.ai_connections`.
    await sql()`insert into account_voices (account_id, connection_id, voice) values (${account!.id}, ${id}, 'marin')`;
    const model = (
      await sql()<{ id: string }[]>`select id from platform.ai_models where connection_id = ${id} and role = 'standard'`
    )[0]!;
    await sql()`insert into ai_usage (tenant_id, feature, provider, model, connection_id, model_id) values (${tenant}, 'chat', 'openai', 'gpt-5', ${id}, ${model.id})`;
    expect(await sql()`select voice from account_voices where connection_id = ${id}`).toEqual([{ voice: "marin" }]);
    await sql()`delete from account_voices where connection_id = ${id}`;
    await sql()`delete from ai_usage where connection_id = ${id}`;
  });
});

describe("the live providers' approvals (policy/live-providers.ts)", () => {
  const entry = (provider: string, mode: string, scope: string | null, table: string) =>
    sql().unsafe(
      `insert into ${table} (tenant_id, provider, mode, legal_basis, dpa_reference, transfer_basis, transfer_details, data_flows)
       values (${scope ? `'${scope}'` : "null"}, '${provider}', '${mode}', 'basis', 'dpa ref', 'eu_only', 'details', 'flows')`,
    );

  it("answers the platform from its table, an organisation from its own, the same with or without the other's entry", async () => {
    expect(await liveApproved(sql(), null, "openai", "live_conversation")).toBe(false);
    expect(await liveApproved(sql(), tenant, "openai", "live_conversation")).toBe(false);
    await entry("openai", "live_conversation", null, "platform.live_provider_approvals");
    expect(await liveApproved(sql(), null, "openai", "live_conversation")).toBe(true);
    expect(await liveApproved(sql(), tenant, "openai", "live_conversation")).toBe(false);
    await entry("mistral", "live_transcription", tenant, "public.live_provider_approvals");
    expect(await liveApproved(sql(), tenant, "mistral", "live_transcription")).toBe(true);
    expect(await liveApproved(sql(), null, "mistral", "live_transcription")).toBe(false);
    expect(await liveApproved(sql(), null, "openai", "live_conversation")).toBe(true);
    expect(await liveApproved(sql(), tenant, "openai", "live_conversation")).toBe(false);
  });
});

describe("the knowledge providers (commons/providers.ts)", () => {
  const fake = (async () =>
    new Response(
      JSON.stringify({ data: { items: [{ title: "T", link: `https://x-${tag}.example.com/a`, body: "B" }] } }),
      {
        headers: { "content-type": "application/json" },
      },
    )) as never;
  const providers = () =>
    new KnowledgeProviders({ sql: sql(), kms: ctx.services.kms, keyring: ctx.services.keyring, fetch: fake });
  const insert = (scope: string | null, name: string) =>
    sql().unsafe<{ id: string }[]>(
      `insert into ${scope ? "public" : "platform"}.knowledge_providers (tenant_id, name, protocol, endpoint, config, rights, enabled, cost_per_call)
       values (${scope ? `'${scope}'` : "null"}, '${name}', 'rest', 'https://api-${tag}.example.com/search',
         '{"method": "GET", "queryParam": "q", "params": {}, "resultsPath": "data.items", "titlePath": "title", "urlPath": "link", "textPath": "body"}',
         'Read', true, 0.01) returning id`,
    );

  it("lists and asks each scope's own, records each call in the table of its scope, and the answers do not change with the other's", async () => {
    const [mine] = await insert(null, "Platform source");
    const aloneList = (await providers().list(null)).map((p) => p.name);
    const aloneSearch = (await providers().search(null, "q", null)).map((h) => h.title);
    expect(aloneList).toEqual(["Platform source"]);
    expect(aloneSearch).toEqual(["T"]);
    expect(await providers().list(tenant)).toEqual([]);
    expect(await sql()`select provider_id from platform.knowledge_provider_calls`).toEqual([{ providerId: mine!.id }]);
    expect(await sql()`select 1 from public.knowledge_provider_calls where tenant_id is null`).toEqual([]);

    const [theirs] = await insert(tenant, "Their source");
    expect((await providers().list(null)).map((p) => p.name)).toEqual(aloneList);
    expect((await providers().search(null, "q", null)).map((h) => h.title)).toEqual(aloneSearch);
    expect((await providers().list(tenant)).map((p) => p.name)).toEqual(["Their source"]);
    expect((await providers().search(tenant, "q", null)).map((h) => h.provider.id)).toEqual([theirs!.id]);
    // Counted: two calls of the platform's provider so far, one of the organisation's, each in its own table.
    expect((await providers().list(null))[0]).toMatchObject({ calls: 2 });
    expect((await providers().list(tenant))[0]).toMatchObject({ calls: 1 });
    expect(await sql()`select count(*)::int as n from platform.knowledge_provider_calls`).toEqual([{ n: 2 }]);
    expect(
      await sql()`select count(*)::int as n from public.knowledge_provider_calls where tenant_id = ${tenant}`,
    ).toEqual([{ n: 1 }]);
  });
});

describe("the kept cost estimate (kits/estimate.ts keptBlockEstimate)", () => {
  it("keeps the platform's in the console's table and an organisation's in the portal's", async () => {
    const estimate = { eur: 0.84, complete: true, parts: [{ key: "x", eur: 0.84 }] };
    const pick = (async () => {
      throw new Error("not asked: the estimate is kept");
    }) as never;
    const seeded = (table: string, scope: string | null) =>
      sql().unsafe(
        `insert into ${table} (tenant_id, kind, eur, detail, computed_at) values (${scope ? `'${scope}'` : "null"}, 'kit_block', 0.84, $1::jsonb, now())`,
        [estimate] as never,
      );
    await seeded("platform.ai_cost_estimates", null);
    expect(await keptBlockEstimate(sql(), pick, null, "medium")).toMatchObject({ eur: 0.84 });
    // An organisation's own is not the platform's: none kept for it, so one is made (not the platform's 0.84) and kept in the portal's table.
    expect((await keptBlockEstimate(sql(), pick, tenant, "medium")).eur).not.toBe(0.84);
    expect(await sql()`select count(*)::int as n from public.ai_cost_estimates where tenant_id = ${tenant}`).toEqual([
      { n: 1 },
    ]);
    await sql()`delete from public.ai_cost_estimates where tenant_id = ${tenant}`;
    await seeded("public.ai_cost_estimates", tenant);
    expect(await keptBlockEstimate(sql(), pick, tenant, "medium")).toMatchObject({ eur: 0.84 });
    expect(await sql()`select count(*)::int as n from platform.ai_cost_estimates`).toEqual([{ n: 1 }]);
  });
});
