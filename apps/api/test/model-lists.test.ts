import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Requests to the stand-in vendors: path and key headers. */
const seen: { path: string; auth?: string; apiKey?: string; googKey?: string; version?: string }[] = [];

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** Each vendor's model list as its API gives it, mixing in models for other tasks. */
const LISTS = {
  openai: [
    { id: "gpt-4o", created: at("2024-05-13") },
    { id: "gpt-5", created: at("2025-08-07") },
    { id: "o3", created: at("2025-04-16") },
    { id: "chatgpt-4o-latest", created: at("2024-08-13") },
    { id: "text-embedding-3-small", created: at("2024-01-22") },
    { id: "text-embedding-3-large", created: at("2024-01-25") },
    { id: "whisper-1", created: at("2023-02-27") },
    { id: "gpt-4o-transcribe", created: at("2025-03-20") },
    { id: "tts-1", created: at("2023-11-03") },
    { id: "gpt-image-1", created: at("2025-04-23") },
    { id: "dall-e-3", created: at("2023-10-31") },
    { id: "omni-moderation-latest", created: at("2024-11-15") },
    { id: "gpt-4o-realtime-preview", created: at("2024-10-01") },
    { id: "gpt-realtime", created: at("2025-08-28") },
    { id: "gpt-live-1", created: at("2026-10-20") },
    { id: "gpt-live-transcribe", created: at("2026-10-20") },
    { id: "gpt-4o-audio-preview", created: at("2024-10-01") },
    { id: "gpt-4o-search-preview", created: at("2025-03-11") },
    { id: "gpt-3.5-turbo-instruct", created: at("2023-08-24") },
    { id: "babbage-002", created: at("2023-08-21") },
    { id: "davinci-002", created: at("2023-08-21") },
    { id: "o1-pro", created: at("2025-03-19") },
    { id: "gpt-5-codex", created: at("2025-09-15") },
  ],
  mistral: [
    { id: "mistral-large-2411", created: at("2024-11-18"), capabilities: { completion_chat: true } },
    { id: "mistral-large-latest", created: at("2024-11-18"), capabilities: { completion_chat: true } },
    { id: "mistral-medium-2508", created: at("2025-08-12"), capabilities: { completion_chat: true } },
    {
      id: "open-mistral-7b",
      created: at("2023-09-27"),
      capabilities: { completion_chat: true },
      deprecation: "2025-03-30T12:00:00Z",
    },
    { id: "mistral-embed", created: at("2023-12-11"), capabilities: { completion_chat: false } },
  ],
  own: [
    { id: "local-model", created: at("2023-11-14") },
    { id: "llama-3.3-70b", created: at("2024-03-09") },
    { id: "nomic-embed-text", created: at("2024-02-01") },
    { id: "whisper-large-v3" },
  ],
};

const json = (res: import("node:http").ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

/**
 * One local server standing in for every vendor under its own path: /openai, /mistral, /anthropic,
 * /gemini (the bases set in config.modelLists), an organisation's own server that wants
 * "Bearer own-key-123" (/own) and one without a model list or key (/bare).
 */
function vendors(): Server {
  return createServer((req: IncomingMessage, res) => {
    req.resume().on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      const auth = req.headers.authorization;
      seen.push({
        path: url.pathname,
        auth,
        apiKey: req.headers["x-api-key"] as string | undefined,
        googKey: req.headers["x-goog-api-key"] as string | undefined,
        version: req.headers["anthropic-version"] as string | undefined,
      });
      const [, who, ...rest] = url.pathname.split("/");
      const path = `/${rest.join("/")}`;
      if (who === "openai" && path === "/v1/models")
        return auth === "Bearer sk-openai-123"
          ? json(res, 200, { object: "list", data: LISTS.openai })
          : json(res, 401, { error: { message: "Incorrect API key" } });
      if (who === "mistral" && path === "/v1/models")
        return auth === "Bearer mistral-key-123"
          ? json(res, 200, { object: "list", data: LISTS.mistral })
          : json(res, 401, { message: "Unauthorized" });
      if (who === "anthropic" && path === "/v1/models") {
        if (req.headers["x-api-key"] !== "ant-key-123")
          return json(res, 401, {
            type: "error",
            error: { type: "authentication_error", message: "invalid x-api-key" },
          });
        // Two pages.
        return url.searchParams.get("after_id") === "claude-sonnet-4-5"
          ? json(res, 200, {
              data: [
                {
                  type: "model",
                  id: "claude-3-haiku-20240307",
                  display_name: "Claude Haiku 3",
                  created_at: "2024-03-07T00:00:00Z",
                },
              ],
              has_more: false,
              last_id: "claude-3-haiku-20240307",
            })
          : json(res, 200, {
              data: [
                {
                  type: "model",
                  id: "claude-opus-5-5",
                  display_name: "Claude Opus 5.5",
                  created_at: "2026-08-01T00:00:00Z",
                },
                {
                  type: "model",
                  id: "claude-sonnet-4-5",
                  display_name: "Claude Sonnet 4.5",
                  created_at: "2025-09-29T00:00:00Z",
                },
              ],
              has_more: true,
              last_id: "claude-sonnet-4-5",
            });
      }
      if (who === "gemini" && path === "/v1beta/models") {
        if (req.headers["x-goog-api-key"] !== "gem-key-123")
          return json(res, 400, {
            error: {
              code: 400,
              message: "API key not valid. Please pass a valid API key.",
              status: "INVALID_ARGUMENT",
            },
          });
        const generate = ["generateContent", "countTokens"];
        return url.searchParams.get("pageToken") === "p2"
          ? json(res, 200, {
              models: [
                {
                  name: "models/gemini-3-pro-preview",
                  displayName: "Gemini 3 Pro Preview",
                  supportedGenerationMethods: generate,
                },
                { name: "models/aqa", supportedGenerationMethods: ["generateAnswer"] },
                { name: "models/imagen-4.0-generate-001", supportedGenerationMethods: ["predict"] },
                { name: "models/gemini-2.5-pro-preview-06-05", supportedGenerationMethods: generate },
              ],
            })
          : json(res, 200, {
              models: [
                {
                  name: "models/gemini-2.5-flash",
                  displayName: "Gemini 2.5 Flash",
                  supportedGenerationMethods: generate,
                },
                { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
                { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: generate },
              ],
              nextPageToken: "p2",
            });
      }
      if (who === "own") {
        if (auth !== "Bearer own-key-123") return json(res, 401, { error: { message: "invalid key" } });
        if (path === "/v1/models") return json(res, 200, { object: "list", data: LISTS.own });
        if (path === "/v1/chat/completions")
          return json(res, 200, {
            model: "local-model",
            choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          });
        if (path === "/v1/embeddings")
          return json(res, 200, { data: [{ index: 0, embedding: [1, 0, 0, 0] }], usage: { prompt_tokens: 1 } });
        if (path === "/v1/audio/transcriptions") return json(res, 200, { segments: [] });
      }
      if (who === "bare" && path === "/v1/chat/completions")
        return json(res, 200, { model: "x", choices: [{ message: { content: "pong" }, finish_reason: "stop" }] });
      json(res, 404, { error: { message: "not found" } });
    });
  });
}

let server: Server;
let base: string;
let ctx: TestContext;

beforeAll(async () => {
  server = vendors();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ctx = await createTestApp({
    modelLists: {
      openaiUrl: `${base}/openai`,
      mistralUrl: `${base}/mistral`,
      anthropicUrl: `${base}/anthropic`,
      geminiUrl: `${base}/gemini`,
    },
  });
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "POST" | "PUT", path: string, payload: object = {}) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), payload });
const models = (u: AuthResponse, provider: string, body: object = {}) =>
  call(u, "POST", `/v1/admin/integrations/${provider}/models`, body);
const ids = (res: { json(): { models: { id: string }[] } }) => res.json().models.map((m) => m.id);

describe("the models an organisation's key may use", () => {
  it("are listed per vendor, only those for chat, newest first", async () => {
    const owner = await signup(ctx.app);
    const openai = await models(owner, "llm", { vendor: "openai", apiKey: "sk-openai-123" });
    expect(openai.statusCode).toBe(200);
    expect(ids(openai)).toEqual(["gpt-5", "o3", "chatgpt-4o-latest", "gpt-4o"]);
    expect(openai.json().listed).toBe(true);
    expect(openai.json().models[0]).toMatchObject({ id: "gpt-5", created: "2025-08-07T00:00:00.000Z" });
    expect(seen.at(-1)).toMatchObject({ path: "/openai/v1/models", auth: "Bearer sk-openai-123" });

    // Mistral flags chat models and those due to be retired.
    expect(ids(await models(owner, "llm", { vendor: "mistral", apiKey: "mistral-key-123" }))).toEqual([
      "mistral-medium-2508",
      "mistral-large-latest",
      "mistral-large-2411",
    ]);

    // Anthropic: every page, with its display names.
    const anthropic = await models(owner, "llm", { vendor: "anthropic", apiKey: "ant-key-123" });
    expect(anthropic.json().models).toEqual([
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", created: "2026-08-01T00:00:00.000Z" },
      { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", created: "2025-09-29T00:00:00.000Z" },
      { id: "claude-3-haiku-20240307", label: "Claude Haiku 3", created: "2024-03-07T00:00:00.000Z" },
    ]);
    expect(seen.at(-1)).toMatchObject({ path: "/anthropic/v1/models", apiKey: "ant-key-123", version: "2023-06-01" });

    // Gemini: models that generate content, without the "models/" prefix; no dates, so by version, stable first.
    const gemini = await models(owner, "llm", { vendor: "gemini", apiKey: "gem-key-123" });
    expect(ids(gemini)).toEqual([
      "gemini-3-pro-preview",
      "gemini-2.5-pro",
      "gemini-2.5-flash",
      "gemini-2.5-pro-preview-06-05",
    ]);
    expect(seen.at(-1)).toMatchObject({ path: "/gemini/v1beta/models", googKey: "gem-key-123" });

    // An own server: everything but obvious embeddings and speech models; none listed without a model list.
    expect(
      ids(await models(owner, "llm", { vendor: "compatible", endpoint: `${base}/own`, apiKey: "own-key-123" })),
    ).toEqual(["llama-3.3-70b", "local-model"]);
    expect((await models(owner, "llm", { vendor: "compatible", endpoint: `${base}/bare` })).json()).toEqual({
      models: [],
      listed: false,
    });
  });

  it("answers wrong keys and missing details like saving does", async () => {
    const owner = await signup(ctx.app);
    for (const body of [
      { vendor: "openai", apiKey: "sk-wrong-000" },
      { vendor: "gemini", apiKey: "gem-wrong-000" },
      { vendor: "anthropic", apiKey: "ant-wrong-000" },
      { vendor: "compatible", endpoint: `${base}/own` },
    ]) {
      const res = await models(owner, "llm", body);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("integration_key_invalid");
    }
    for (const body of [{}, { vendor: "openai" }, { vendor: "compatible" }])
      expect((await models(owner, "llm", body)).json().error).toBe("validation_failed");
    expect((await models(owner, "llm", { vendor: "compatible", endpoint: `${base}/own?x=1` })).json().error).toBe(
      "llm_endpoint_invalid",
    );
    expect((await models(owner, "speech", { endpoint: "ftp://whisper.example.com" })).json().error).toBe(
      "speech_endpoint_insecure",
    );
    // Unreachable or failing servers are the provider's failure.
    const broken = await models(owner, "llm", {
      vendor: "compatible",
      endpoint: "http://127.0.0.1:9",
      apiKey: "own-key-123",
    });
    expect(broken.statusCode).toBe(502);
    expect(broken.json().error).toBe("integration_provider");
  });

  it("lists OpenAI's realtime and live models for conversations, not its live transcription (ADR 0237)", async () => {
    const owner = await signup(ctx.app);
    const res = await call(owner, "POST", "/v1/admin/ai/models/list", {
      kind: "voice",
      vendor: "openai",
      apiKey: "sk-openai-123",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(ids(res)).toEqual(["gpt-live-1", "gpt-realtime"]);
  });

  it("lists embeddings and speech models for their task", async () => {
    const owner = await signup(ctx.app);
    // OpenAI when no address is given.
    expect(ids(await models(owner, "embeddings", { apiKey: "sk-openai-123" }))).toEqual([
      "text-embedding-3-large",
      "text-embedding-3-small",
    ]);
    expect(ids(await models(owner, "speech", { apiKey: "sk-openai-123" }))).toEqual(["whisper-1"]);
    expect((await models(owner, "embeddings")).json().error).toBe("validation_failed");
    expect(
      ids(await models(owner, "embeddings", { endpoint: "https://api.mistral.ai", apiKey: "mistral-key-123" })),
    ).toEqual(["mistral-embed"]);
    // An own server: all of its models.
    expect(ids(await models(owner, "embeddings", { endpoint: `${base}/own`, apiKey: "own-key-123" }))).toEqual([
      "llama-3.3-70b",
      "nomic-embed-text",
      "local-model",
      "whisper-large-v3",
    ]);
    expect((await models(owner, "speech", { endpoint: `${base}/bare` })).json()).toEqual({ models: [], listed: false });
  });

  it("use the stored key for the same server, so admins change the model without typing it again", async () => {
    const owner = await signup(ctx.app);
    const own = { vendor: "compatible", endpoint: `${base}/own` };
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/llm", { ...own, apiKey: "own-key-123", model: "local-model" }))
        .statusCode,
    ).toBe(200);
    const listed = await models(owner, "llm", own);
    expect(ids(listed)).toEqual(["llama-3.3-70b", "local-model"]);
    expect(seen.at(-1)).toMatchObject({ path: "/own/v1/models", auth: "Bearer own-key-123" });

    const changed = await call(owner, "PUT", "/v1/admin/integrations/llm", { ...own, model: "llama-3.3-70b" });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().integration).toMatchObject({ model: "llama-3.3-70b", keyHint: expect.any(String) });
    expect(seen.at(-1)).toMatchObject({ path: "/own/v1/chat/completions", auth: "Bearer own-key-123" });

    // Speech recognition and embeddings the same.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/integrations/speech", {
          endpoint: `${base}/own`,
          apiKey: "own-key-123",
          model: "whisper-large-v3",
        })
      ).statusCode,
    ).toBe(200);
    expect(ids(await models(owner, "speech", { endpoint: `${base}/own` }))).toContain("whisper-large-v3");
    expect(
      (
        await call(owner, "PUT", "/v1/admin/integrations/embeddings", {
          endpoint: `${base}/own`,
          apiKey: "own-key-123",
          model: "nomic-embed-text",
        })
      ).statusCode,
    ).toBe(200);
    expect(ids(await models(owner, "embeddings", { endpoint: `${base}/own` }))).toContain("nomic-embed-text");

    // Not for another vendor, and never another organisation's key.
    expect((await models(owner, "llm", { vendor: "openai" })).json().error).toBe("validation_failed");
    const other = await signup(ctx.app);
    expect((await models(other, "llm", own)).json().error).toBe("integration_key_invalid");
  });

  it("are for admins only, and only where there is a model to choose", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await models(trainer, "llm", { vendor: "openai", apiKey: "sk-openai-123" })).statusCode).toBe(403);
    const deepl = await models(owner, "deepl", { apiKey: "deepl-key-123" });
    expect(deepl.statusCode).toBe(400);
    expect(deepl.json().error).toBe("validation_failed");
  });
});
