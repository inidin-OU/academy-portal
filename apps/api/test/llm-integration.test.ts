import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MentorStreamEvent } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, removePrimary, saveScopeSettings, setPrimary } from "../src/ai/connections.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { addUser, bearer, platformAccountSession, signup, type TestContext } from "./helpers.js";

/** Requests to the organisation's own model server: path, key and body. */
const seen: {
  path: string;
  auth: string | undefined;
  body: { model?: string; stream?: boolean; response_format?: unknown };
}[] = [];
/** The last streamed chat request: the companion's note-taking (ADR 0139) follows its answer as a call of its own. */
const lastStreamed = () => seen.filter((r) => r.body.stream).at(-1);

/** An organisation's own OpenAI-compatible model server (vLLM, Ollama, …); one with a key wants "Bearer own-key-123". */
function ownModel(needsKey: boolean): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        model?: string;
        stream?: boolean;
        response_format?: unknown;
      };
      seen.push({ path: req.url ?? "", auth: req.headers.authorization, body });
      if (needsKey && req.headers.authorization !== "Bearer own-key-123") {
        res.writeHead(401, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "invalid key" } }));
      }
      if (body.model !== "local-model") {
        res.writeHead(404, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: `model ${body.model} not found` } }));
      }
      if (body.response_format) {
        // Practice questions ask for JSON.
        const questions = [
          {
            prompt: "What gives pods a stable address?",
            options: ["A Service", "A label"],
            correctOptionIndexes: [0],
            explanation: "A Service has a virtual IP.",
          },
        ];
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(
          JSON.stringify({
            model: "local-model",
            choices: [{ message: { content: JSON.stringify({ questions }) }, finish_reason: "stop" }],
            usage: { prompt_tokens: 30, completion_tokens: 20 },
          }),
        );
      }
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({ model: "local-model", choices: [{ delta: { content: "Hello from our own model." } }] })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 6 } })}\n\n`,
        );
        return res.end("data: [DONE]\n\n");
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          model: "local-model",
          choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      );
    });
  });
}

let open: Server;
let locked: Server;
let ctx: TestContext;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  open = ownModel(false);
  locked = ownModel(true);
  await Promise.all([open, locked].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  // As in production: no fallback, only what organisations connect and the platform sets.
  ctx = await createPublicAiTestApp({ ai: { ...loadConfig().ai, fallback: null } });
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings (the fallback answers).
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  open.close();
  locked.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const features = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/features")).json();
const events = (body: string) =>
  body
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);

/** A published course with one reading, indexed for retrieval. */
async function course(owner: AuthResponse) {
  const c = (
    await call(owner, "POST", "/v1/courses", { title: "Kubernetes Networking", summary: "Pods and Services." })
  ).json().course;
  const m = (await call(owner, "POST", `/v1/courses/${c.id}/modules`, { title: "Basics" })).json().module;
  await call(owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
    type: "reading",
    title: "Services explained",
    skillTags: ["k8s.services"],
    // Practice searches the material for the course title when nobody has weak spots yet.
    content: { body: "Kubernetes networking: a Service gives a set of pods a stable virtual IP." },
  });
  await call(owner, "POST", `/v1/courses/${c.id}/publish`);
  await reindexCourse(ctx.services.sql, owner.user.tenantId, c.id);
  return c as { id: string };
}

describe("the language model per organisation", () => {
  it("is missing until an admin connects one: every AI feature answers ai_not_connected", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect(await features(trainer)).toMatchObject({
      aiCompanion: false,
      platformAi: false,
      practice: false,
      languageModel: false,
      // Said, with the way to the organisation's administrators, instead of the companion vanishing.
      companionOrgMissing: "model",
    });
    const refused = await call(trainer, "POST", "/v1/mentor/practice", { courseId: owner.user.tenantId, count: 1 });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("ai_not_connected");
    await expect(ctx.services.ai.providerFor(owner.user.tenantId)).rejects.toMatchObject({
      statusCode: 409,
      code: "ai_not_connected",
    });
    expect(await ctx.services.ai.llm.forTenant(owner.user.tenantId)).toBeNull();
    // Whose account, whose AI: the organisation's own accounts use its models for the companion too.
    const companion = await call(trainer, "POST", "/v1/mentor/conversations", {});
    expect(companion.statusCode).toBe(409);
    expect(companion.json().error).toBe("ai_not_connected");
    await expect(ctx.services.ai.platformProvider()).rejects.toMatchObject({
      statusCode: 409,
      code: "platform_ai_off",
    });
  });

  it("checks what an admin enters before storing it", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const save = (body: object) => call(owner, "PUT", "/v1/admin/integrations/llm", body);

    expect(
      (await call(trainer, "PUT", "/v1/admin/integrations/llm", { vendor: "openai", apiKey: "sk-test-123456" }))
        .statusCode,
    ).toBe(403);
    // The vendor is required; vendors' APIs need a key; an own server needs its address and model name.
    for (const body of [
      { apiKey: "sk-test-123456" },
      { vendor: "openai" },
      { vendor: "anthropic", model: "claude-x" },
      { vendor: "compatible", model: "local-model" },
      { vendor: "compatible", endpoint: url(open) },
    ]) {
      const res = await save(body);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("validation_failed");
    }
    expect((await save({ vendor: "someone", apiKey: "sk-test-123456" })).json().error).toBe("validation_failed");
    expect(
      (
        await save({ vendor: "compatible", endpoint: "https://models.example.com/v1?key=1", model: "local-model" })
      ).json().error,
    ).toBe("llm_endpoint_invalid");

    // The server is asked first: a refused key or an unknown model is not stored.
    const wrongKey = await save({
      vendor: "compatible",
      endpoint: url(locked),
      apiKey: "wrong-key-123",
      model: "local-model",
    });
    expect(wrongKey.statusCode).toBe(400);
    expect(wrongKey.json().error).toBe("integration_key_invalid");
    const wrongModel = await save({
      vendor: "compatible",
      endpoint: url(locked),
      apiKey: "own-key-123",
      model: "other-model",
    });
    expect(wrongModel.statusCode).toBe(502);
    expect(wrongModel.json().error).toBe("integration_provider");
    expect(
      (await call(owner, "GET", "/v1/admin/integrations"))
        .json()
        .integrations.find((i: { provider: string }) => i.provider === "llm"),
    ).toMatchObject({
      connected: false,
      vendor: null,
    });

    const saved = await save({
      vendor: "compatible",
      endpoint: url(locked),
      apiKey: "own-key-123",
      model: "local-model",
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().integration).toMatchObject({
      provider: "llm",
      connected: true,
      vendor: "compatible",
      model: "local-model",
      endpoint: url(locked),
      accountName: `${new URL(url(locked)).host} · local-model`,
    });
    expect(saved.json().integration.keyHint).not.toContain("own-key-123");
    expect(seen.at(-1)).toMatchObject({
      path: "/v1/chat/completions",
      auth: "Bearer own-key-123",
      body: { model: "local-model" },
    });
    const [entry] = await ctx.services.sql<{ details: { vendor: string } }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'integration.connected' order by seq desc limit 1
    `;
    expect(entry!.details).toMatchObject({ provider: "llm", vendor: "compatible", model: "local-model" });
  });

  it("makes practice questions with the organisation's own model once connected, and stops when it is removed", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const other = await signup(ctx.app);
    const c = await course(owner);
    // An own server may need no key.
    const saved = await call(owner, "PUT", "/v1/admin/integrations/llm", {
      vendor: "compatible",
      endpoint: url(open),
      model: "local-model",
    });
    expect(saved.json().integration).toMatchObject({ connected: true, keyHint: null, vendor: "compatible" });

    // Practice and the companion run on it (whose account, whose AI).
    expect(await features(trainer)).toMatchObject({ aiCompanion: true, practice: true, languageModel: true });
    expect(await features(other)).toMatchObject({ practice: false, languageModel: false });
    expect((await ctx.services.ai.providerFor(owner.user.tenantId)).name).toBe("compatible");

    const res = await call(trainer, "POST", "/v1/mentor/practice", { courseId: c.id, count: 1 });
    expect(res.statusCode).toBe(201);
    expect(res.json().practice.questions).toHaveLength(1);
    expect(seen.at(-1)).toMatchObject({
      auth: undefined,
      body: { model: "local-model", response_format: { type: "json_object" } },
    });
    const [usage] = await ctx.services
      .sql`select provider, model, input_tokens from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'practice'`;
    expect(usage).toMatchObject({ provider: "compatible", model: "local-model", inputTokens: 30 });

    expect((await call(owner, "DELETE", "/v1/admin/integrations/llm")).json().integration).toMatchObject({
      connected: false,
      vendor: null,
    });
    expect(await features(trainer)).toMatchObject({ practice: false, languageModel: false });
    expect((await call(trainer, "POST", "/v1/mentor/practice", { courseId: c.id, count: 1 })).json().error).toBe(
      "ai_not_connected",
    );
  });
});

describe("the platform's AI for the companion", () => {
  // The admin console sets it up: the companion's model serving first, the switch, or removed.
  const platformAi = async (
    change: { enabled?: boolean; model?: { endpoint: string; apiKey: string | null; model: string } } | "remove",
  ) => {
    await inScope(ctx.services.sql, null, async (tx) => {
      if (change === "remove") {
        await removePrimary(tx, null, "chat");
        await saveScopeSettings(tx, null, { enabled: false }, null);
        return;
      }
      if (change.model) {
        const { endpoint, apiKey, model } = change.model;
        await setPrimary(tx, null, new AiKeys({ kms: ctx.services.kms }), "chat", {
          vendor: "compatible",
          apiKey,
          keyHint: apiKey ? "…123" : null,
          endpoint,
          model,
          by: null,
        });
      }
      await saveScopeSettings(tx, null, { enabled: change.enabled }, null);
    });
    ctx.services.ai.platform.forget();
  };

  it("answers the platform's own learners while it is on, not the organisation's accounts, and stops when it is off or removed", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    // A free learner of the platform taking a course here (ADR 0023): the platform's AI serves them.
    await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
    await platformAi({ enabled: true, model: { endpoint: url(locked), apiKey: "own-key-123", model: "local-model" } });
    // Sealed with the platform key.
    const [row] = await ctx.services.sql<{ apiKey: string }[]>`select api_key from platform.ai_connections`;
    expect(Buffer.from(row!.apiKey, "base64").toString("utf8")).not.toContain("own-key-123");
    expect(ctx.services.kms.openSecret(Buffer.from(row!.apiKey, "base64"))).toBe("own-key-123");

    // Whose account, whose AI (ADR 0109): the organisation has no model, so its trainer has no companion.
    expect(await features(trainer)).toMatchObject({
      aiCompanion: false,
      platformAi: true,
      practice: false,
      languageModel: false,
      companionOrgMissing: "model",
    });
    expect((await call(trainer, "POST", "/v1/mentor/conversations", {})).json().error).toBe("ai_not_connected");
    expect(await features(learner)).toMatchObject({
      aiCompanion: true,
      platformAi: true,
      practice: true,
      languageModel: false,
      // The platform's own learner: the platform's AI, nothing for the organisation to set up.
      companionOrgMissing: null,
    });
    expect((await ctx.services.ai.platformProvider()).name).toBe("compatible");
    const id = (await call(learner, "POST", "/v1/mentor/conversations", {})).json().conversation.id;
    const res = await call(learner, "POST", `/v1/mentor/conversations/${id}/messages`, { text: "Hello there" });
    expect(events(res.body).find((e) => e.type === "done")).toMatchObject({
      message: { text: "Hello from our own model." },
    });
    expect(lastStreamed()).toMatchObject({ auth: "Bearer own-key-123", body: { model: "local-model", stream: true } });
    // Budgets still count per organisation; the platform's use is told apart, with its connection and model.
    const [usage] = await ctx.services.sql`
      select provider, model, input_tokens, purpose, connection_id is not null as routed from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'mentor'
    `;
    expect(usage).toMatchObject({
      provider: "platform:compatible",
      model: "local-model",
      inputTokens: 12,
      purpose: "chat.companion",
      routed: true,
    });

    // Once the organisation connects its own model, its trainer's companion runs on it.
    await call(owner, "PUT", "/v1/admin/integrations/llm", {
      vendor: "compatible",
      endpoint: url(open),
      model: "local-model",
    });
    expect(await features(trainer)).toMatchObject({ aiCompanion: true, languageModel: true });
    const own = (await call(trainer, "POST", "/v1/mentor/conversations", {})).json().conversation.id;
    await call(trainer, "POST", `/v1/mentor/conversations/${own}/messages`, { text: "Hello there" });
    expect(lastStreamed()).toMatchObject({ auth: undefined, body: { model: "local-model", stream: true } });
    const [mine] = await ctx.services
      .sql`select provider from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'mentor' and user_id = ${trainer.user.id}`;
    expect(mine).toMatchObject({ provider: "compatible" });

    // Off: refused for the platform's learners, and the portal tells them it isn't set up (not the organisation's staff).
    await platformAi({ enabled: false });
    const free = await platformAccountSession(ctx);
    expect(await features(learner)).toMatchObject({ aiCompanion: false, platformAi: false, companionNotSetUp: true });
    expect(await features(free)).toMatchObject({ aiCompanion: false, platformAi: false, companionNotSetUp: true });
    expect(await features(trainer)).toMatchObject({ companionNotSetUp: false });
    expect((await call(learner, "POST", "/v1/mentor/conversations", {})).json().error).toBe("platform_ai_off");
    // On again with the stored key: the companion is there, the hint gone.
    await platformAi({ enabled: true });
    expect(await features(learner)).toMatchObject({ aiCompanion: true, companionNotSetUp: false });
    expect(await features(free)).toMatchObject({ aiCompanion: true, companionNotSetUp: false });

    // Removed: no key left.
    await platformAi("remove");
    const [left] = await ctx.services.sql<{ n: number }[]>`select count(*)::int as n from platform.ai_connections`;
    expect(left!.n).toBe(0);
    expect(await features(learner)).toMatchObject({ aiCompanion: false, platformAi: false });
  });
});
