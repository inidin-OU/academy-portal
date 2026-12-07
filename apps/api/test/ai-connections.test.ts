import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiModelRole, AiPurpose, AiSetupView, AuthResponse, MentorStreamEvent } from "@academy/contracts";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { loadConfig } from "../src/config.js";
import { addUser, bearer, signup, type TestContext } from "./helpers.js";

/** What each own model server was asked: its name, the model and whether it streamed. */
const seen: { server: string; model?: string; stream?: boolean }[] = [];
/** Models that answer 503 for now (an outage), on every server. */
const failing = new Set<string>();

/** An OpenAI-compatible model server with any model, embeddings included; models in `failing` are down. */
function modelServer(name: string): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      if (req.url?.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(
          JSON.stringify({ data: [{ id: `${name}-large` }, { id: `${name}-small` }, { id: `${name}-embed` }] }),
        );
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        model?: string;
        stream?: boolean;
        input?: string[];
      };
      seen.push({ server: name, model: body.model, stream: body.stream });
      if (body.model && failing.has(body.model)) {
        res.writeHead(503, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "overloaded" } }));
      }
      if (req.url?.endsWith("/embeddings")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(
          JSON.stringify({
            data: (body.input ?? []).map((_, index) => ({ index, embedding: [0.1, 0.2, 0.3, 0.4] })),
            usage: { prompt_tokens: 3 },
          }),
        );
      }
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: `Answer from ${name} ${body.model}.` } }] })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 500 } })}\n\n`,
        );
        return res.end("data: [DONE]\n\n");
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      );
    });
  });
}

let alpha: Server;
let beta: Server;
let ctx: TestContext;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  alpha = modelServer("alpha");
  beta = modelServer("beta");
  await Promise.all([alpha, beta].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  // As in production: no fallback, only what is connected.
  ctx = await createPublicAiTestApp({ ai: { ...loadConfig().ai, fallback: null } });
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  alpha.close();
  beta.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const setup = async (u: AuthResponse): Promise<AiSetupView> => (await call(u, "GET", "/v1/admin/ai")).json().ai;
const events = (body: string) =>
  body
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);

/** A provider on an own server with a model per role; returns its id. */
async function provider(u: AuthResponse, server: Server, models: Record<string, string>, extra: object = {}) {
  const made = await call(u, "POST", "/v1/admin/ai/connections", {
    vendor: "compatible",
    endpoint: url(server),
    models,
    ...extra,
  });
  expect(made.statusCode).toBe(201);
  return made.json().id as string;
}

/** A provider of the platform's AI on an own server, stored as the admin console stores it; returns its id. */
const platformProvider = (server: Server, models: Partial<Record<AiModelRole, string>>, voice?: string) =>
  inScope(ctx.services.sql, null, async (tx) => {
    const id = await insertConnection(
      tx,
      null,
      new AiKeys({ kms: ctx.services.kms }),
      { name: new URL(url(server)).host, vendor: "compatible", apiKey: null, keyHint: null, endpoint: url(server) },
      null,
    );
    for (const [role, model] of Object.entries(models))
      await setModel(tx, null, id, {
        role: role as AiModelRole,
        model: model!,
        voice: role === "speech" ? voice : undefined,
      });
    return id;
  });

/** The platform AI's tasks and its switch, as the admin console saves them. */
async function platformRouting(enabled: boolean, routes: Partial<Record<AiPurpose, string[]>>) {
  await inScope(ctx.services.sql, null, async (tx) => {
    await saveRoutes(tx, null, routes, true);
    await saveScopeSettings(tx, null, { enabled }, null);
  });
  ctx.services.aiRouter.forget(null);
}

async function ask(u: AuthResponse) {
  const id = (await call(u, "POST", "/v1/mentor/conversations", {})).json().conversation.id;
  const res = await call(u, "POST", `/v1/mentor/conversations/${id}/messages`, { text: "Hello there" });
  return (events(res.body).find((e) => e.type === "done") as { message: { text: string } } | undefined)?.message.text;
}

describe("AI providers of an organisation", () => {
  it("are added in one step with a model per role, by administrators only; the first serves at once", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer, "GET", "/v1/admin/ai")).statusCode).toBe(403);
    expect(
      (
        await call(trainer, "POST", "/v1/admin/ai/connections", {
          vendor: "compatible",
          endpoint: url(alpha),
          models: { standard: "alpha-small" },
        })
      ).statusCode,
    ).toBe(403);
    expect(await setup(owner)).toMatchObject({ connections: [], routes: {} });

    // The models a key may use, before the provider exists.
    const listed = await call(owner, "POST", "/v1/admin/ai/models/list", {
      kind: "chat",
      vendor: "compatible",
      endpoint: url(alpha),
    });
    expect(listed.json().models.map((m: { id: string }) => m.id)).toEqual(
      expect.arrayContaining(["alpha-large", "alpha-small"]),
    );

    // Vendors' APIs need a key, own servers an address, and a provider at least one model.
    expect(
      (await call(owner, "POST", "/v1/admin/ai/connections", { vendor: "mistral", models: { standard: "m" } })).json()
        .error,
    ).toBe("validation_failed");
    expect(
      (
        await call(owner, "POST", "/v1/admin/ai/connections", { vendor: "compatible", models: { standard: "m" } })
      ).json().error,
    ).toBe("validation_failed");
    expect(
      (
        await call(owner, "POST", "/v1/admin/ai/connections", {
          vendor: "compatible",
          endpoint: url(alpha),
          models: {},
        })
      ).json().error,
    ).toBe("validation_failed");

    const a = await provider(
      owner,
      alpha,
      { reasoning: "alpha-large", standard: "alpha-small", embeddings: "alpha-embed" },
      { name: "Alpha", prices: { standard: { input: 2, output: 6 } } },
    );
    let ai = await setup(owner);
    // The first provider serves everything and makes the embeddings, as before with one model.
    expect(ai.routes).toEqual({ "chat.default": [a], embeddings: [a] });
    expect(ai.connections[0]).toMatchObject({ id: a, name: "Alpha", keyHint: null, checkError: null });
    expect(ai.connections[0]!.models).toMatchObject({
      reasoning: { role: "reasoning", kind: "chat", model: "alpha-large" },
      standard: { model: "alpha-small", inputPrice: 2, outputPrice: 6 },
      embeddings: { kind: "embeddings", model: "alpha-embed" },
    });
    expect(
      (await call(owner, "GET", "/v1/admin/integrations"))
        .json()
        .integrations.find((i: { provider: string }) => i.provider === "llm"),
    ).toMatchObject({
      connected: true,
      model: "alpha-small",
    });

    // More providers, more than two.
    await provider(owner, beta, { standard: "beta-small" }, { name: "Beta" });
    await provider(owner, alpha, { fast: "alpha-small" }, { name: "Alpha drafts" });
    ai = await setup(owner);
    expect(ai.connections.map((x) => x.name)).toEqual(["Alpha", "Beta", "Alpha drafts"]);
    expect(ai.routes["chat.default"]).toEqual([a]);

    // Another organisation sees none of it.
    const other = await signup(ctx.app);
    expect((await setup(other)).connections).toEqual([]);
    expect((await call(other, "DELETE", `/v1/admin/ai/connections/${a}`)).statusCode).toBe(404);
  });

  it("gives tasks providers in order; a task takes the model of its role, and a failing provider hands over", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const a = await provider(
      owner,
      alpha,
      { reasoning: "alpha-large", standard: "alpha-small" },
      { prices: { standard: { input: 2, output: 6 } } },
    );
    const b = await provider(
      owner,
      beta,
      { standard: "beta-small", embeddings: "beta-embed" },
      { prices: { standard: { input: 2, output: 6 } } },
    );

    // A provider without an embeddings model can't make embeddings; the default needs a provider.
    const noEmbed = await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { "chat.default": [a], embeddings: [a] },
    });
    expect(noEmbed.json().error).toBe("validation_failed");
    expect((await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { "chat.companion": [a] } })).json().error).toBe(
      "validation_failed",
    );
    const unknown = await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { "chat.default": ["00000000-0000-4000-8000-000000000000"] },
    });
    expect(unknown.json().error).toBe("validation_failed");

    const saved = await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { "chat.default": [b], "chat.companion": [a, b], embeddings: [b] },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().ai.routes).toEqual({ "chat.default": [b], "chat.companion": [a, b], embeddings: [b] });
    // The companion needs a standard model: alpha's.
    expect(await ask(trainer)).toBe("Answer from alpha alpha-small.");

    // Alpha is down: beta steps in, and the call is recorded against beta with its cost.
    failing.add("alpha-small");
    expect(await ask(trainer)).toBe("Answer from beta beta-small.");
    const [usage] = await ctx.services.sql<{ connectionId: string; costEur: string; purpose: string }[]>`
      select connection_id, cost_eur, purpose from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'mentor' order by id desc limit 1
    `;
    expect(usage).toMatchObject({ connectionId: b, purpose: "chat.companion" });
    // 1,000 tokens in at 2 €/M and 500 out at 6 €/M.
    expect(Number(usage!.costEur)).toBeCloseTo(0.005, 6);
    expect((await setup(owner)).connections.find((x) => x.id === b)!.spentThisMonth).toBeGreaterThan(0);
    failing.delete("alpha-small");
    ctx.services.aiRouter.breaker.reset();

    // A task that needs a reasoning model takes the provider's; one without takes its standard model.
    const router = ctx.services.aiRouter;
    await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { "chat.default": [b], "chat.course": [a], embeddings: [b] },
    });
    seen.length = 0;
    await (await router.chat(owner.user.tenantId, "chat.course"))!.check();
    expect(seen.at(-1)).toMatchObject({ server: "alpha", model: "alpha-large" });
    await (await router.chat(owner.user.tenantId, "chat.studio.plan"))!.check();
    expect(seen.at(-1)).toMatchObject({ server: "beta", model: "beta-small" });
    expect(await router.embeddingsLink(owner.user.tenantId)).toMatchObject({ connectionId: b, model: "beta-embed" });
  });

  it("skips a provider over its monthly budget while another is there", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const a = await provider(
      owner,
      alpha,
      { standard: "alpha-budget" },
      { prices: { standard: { input: 2, output: 6 } } },
    );
    const b = await provider(owner, beta, { standard: "beta-budget" });
    await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { "chat.default": [a, b] } });
    expect(await ask(trainer)).toBe("Answer from alpha alpha-budget.");
    const changed = await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, { monthlyBudget: 0 });
    expect(changed.json().ai.connections.find((x: { id: string }) => x.id === a).monthlyBudget).toBe(0);
    expect(await ask(trainer)).toBe("Answer from beta beta-budget.");
    // With no other provider left, the one over budget still answers rather than nothing.
    await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { "chat.default": [a] } });
    expect(await ask(trainer)).toBe("Answer from alpha alpha-budget.");
  });

  it("changes a provider's models; a task left without a suitable model loses it", async () => {
    const owner = await signup(ctx.app);
    const a = await provider(owner, alpha, { standard: "alpha-one", embeddings: "alpha-embed" });
    const b = await provider(owner, beta, { standard: "beta-one" });
    await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { "chat.default": [a, b], embeddings: [a] } });

    // A new model is checked first: one that fails is not stored.
    failing.add("alpha-down");
    const refused = await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, {
      models: { reasoning: "alpha-down" },
    });
    expect(refused.statusCode).toBe(502);
    expect((await setup(owner)).connections.find((x) => x.id === a)!.models.reasoning).toBeUndefined();
    failing.delete("alpha-down");

    const changed = await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, {
      name: "Alpha main",
      models: { reasoning: "alpha-large", embeddings: null },
    });
    expect(changed.statusCode).toBe(200);
    const ai = changed.json().ai as AiSetupView;
    expect(ai.connections.find((x) => x.id === a)).toMatchObject({
      name: "Alpha main",
      models: { reasoning: { model: "alpha-large" }, standard: { model: "alpha-one" } },
    });
    expect(ai.routes).toEqual({ "chat.default": [a, b] });

    // The one-step API changes the default's first provider and keeps the others.
    const saved = await call(owner, "PUT", "/v1/admin/integrations/llm", {
      vendor: "compatible",
      endpoint: url(alpha),
      model: "alpha-two",
    });
    expect(saved.json().integration).toMatchObject({ connected: true, model: "alpha-two" });
    expect((await setup(owner)).routes["chat.default"]).toEqual([a, b]);

    const gone = await call(owner, "DELETE", `/v1/admin/ai/connections/${a}`);
    expect(gone.json().ai.routes).toEqual({ "chat.default": [b] });
    const checked = await call(owner, "POST", `/v1/admin/ai/connections/${b}/check`);
    expect(checked.json().ai.connections[0]).toMatchObject({ checkError: null });
  });

  it("keeps each model's effort, each task's own and the cache prices, the organisation's alone (ADR 0416, 0418)", async () => {
    const owner = await signup(ctx.app);
    const other = await signup(ctx.app);
    const a = await provider(
      owner,
      alpha,
      { reasoning: "alpha-large", standard: "alpha-small" },
      {
        efforts: { reasoning: "high" },
        prices: { reasoning: { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 } },
      },
    );
    let ai = await setup(owner);
    expect(ai.defaultEffort).toBe("medium");
    expect(ai.connections[0]!.models.reasoning).toMatchObject({
      effort: "high",
      inputPrice: 4,
      cacheReadPrice: 0.4,
      cacheWritePrice: 5,
    });
    expect(ai.connections[0]!.models.standard).toMatchObject({ effort: null, cacheReadPrice: null });

    // Back to the default; a cache price on its own; a wrong level refused.
    ai = (
      await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, {
        efforts: { reasoning: null, standard: "low" },
        prices: { reasoning: { input: 4, output: 20, cacheRead: 0.5 } },
      })
    ).json().ai;
    expect(ai.connections[0]!.models.reasoning).toMatchObject({
      effort: null,
      cacheReadPrice: 0.5,
      cacheWritePrice: 5,
    });
    expect(ai.connections[0]!.models.standard!.effort).toBe("low");
    expect(
      (await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, { efforts: { reasoning: "extreme" } })).statusCode,
    ).toBe(400);

    // The tasks' own; only text tasks take one; the routes alone leave them.
    const routes = { "chat.default": [a] };
    expect(
      (await call(owner, "PUT", "/v1/admin/ai/routing", { routes, efforts: { "speech.narration": "low" } })).statusCode,
    ).toBe(400);
    ai = (
      await call(owner, "PUT", "/v1/admin/ai/routing", {
        routes,
        efforts: { "chat.companion": "max", "chat.course": null },
      })
    ).json().ai;
    expect(ai.efforts).toEqual({ "chat.companion": "max" });
    expect((await call(owner, "PUT", "/v1/admin/ai/routing", { routes })).json().ai.efforts).toEqual({
      "chat.companion": "max",
    });
    expect((await setup(other)).efforts).toEqual({});

    // The router takes them: the task's own above the model's.
    const tenant = (
      await ctx.services.sql<{ tenantId: string }[]>`select tenant_id from ai_connections where id = ${a}`
    )[0]!.tenantId;
    ctx.services.aiRouter.forget(tenant);
    const { chains } = await ctx.services.aiRouter.chains(tenant);
    expect(chains.efforts).toEqual({ "chat.companion": "max" });
    const [log] = await ctx.services.sql<{ details: { efforts?: unknown } }[]>`
      select details from audit_log where tenant_id = ${tenant} and action = 'ai.routing_changed' and details ? 'efforts' order by seq desc limit 1`;
    expect(log!.details.efforts).toEqual({ "chat.companion": "max" });
  });
});

describe("the platform's AI providers", () => {
  it("are no organisation's, and its switch comes with the tasks", async () => {
    const owner = await signup(ctx.app);
    const a = await platformProvider(alpha, { standard: "alpha-platform" });
    const b = await platformProvider(beta, { standard: "beta-platform" });
    // Its rows are no organisation's.
    expect((await setup(owner)).connections).toEqual([]);

    await platformRouting(true, { "chat.default": [b], "chat.companion": [a] });
    // The platform's own learners are answered by its companion's provider.
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
    expect(await ask(learner)).toBe("Answer from alpha alpha-platform.");

    await platformRouting(false, { "chat.default": [b] });
    await expect(ctx.services.ai.platformProvider()).rejects.toMatchObject({ code: "platform_ai_off" });
  });
});
