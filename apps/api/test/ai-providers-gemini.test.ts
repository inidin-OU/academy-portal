// The Gemini provider, pictures sent with a request, the mentor on another provider and the development fallback.
// One part of the AI provider tests (see ai-providers.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { MentorStreamEvent } from "@academy/contracts";
import { OpenAiCompatibleProvider } from "../src/ai/openai-compatible.js";
import { GeminiProvider } from "../src/ai/gemini.js";
import { RefusalError, searchResultBlocks, type RawCitation } from "../src/ai/provider.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { bearer, createTestApp, signup } from "./helpers.js";

// ── A scriptable fake for the OpenAI, Mistral and Gemini HTTP APIs ──────────
interface Seen {
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
}
const seen: Seen[] = [];
let script: ((req: Seen) => { status?: number; sse?: unknown[]; json?: unknown }) | null = null;
let base = "";
const server: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const entry: Seen = { path: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : {} };
    seen.push(entry);
    const reply = script!(entry);
    if (reply.sse) {
      res.writeHead(reply.status ?? 200, { "content-type": "text/event-stream" });
      for (const event of reply.sse)
        res.write(`data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`);
      return res.end();
    }
    res.writeHead(reply.status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(reply.json));
  });
});
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const openAiChunks = (texts: string[], extra: { finish?: string; usage?: object } = {}) => [
  ...texts.map((t) => ({ model: "gpt-test-2026", choices: [{ delta: { content: t }, finish_reason: null }] })),
  { model: "gpt-test-2026", choices: [{ delta: {}, finish_reason: extra.finish ?? "stop" }] },
  {
    model: "gpt-test-2026",
    choices: [],
    usage: extra.usage ?? { prompt_tokens: 120, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 20 } },
  },
  "[DONE]",
];

const sources = [
  {
    title: "Five rights",
    uri: "academy:lo:a",
    text: "Check the patient's wristband before any medication. Then confirm the drug.",
  },
  { title: "Doses", uri: "academy:lo:b", text: "Dose equals prescribed amount divided by stock strength." },
];
const turn = (question: string) => [...searchResultBlocks(sources), { type: "text" as const, text: question }];

describe("Gemini", () => {
  const gemini = () => new GeminiProvider({ apiKey: "g-key", model: "gemini-test", baseUrl: base });

  it("streams a cited answer, skipping thinking parts", async () => {
    script = () => ({
      sse: [
        { candidates: [{ content: { parts: [{ text: "planning", thought: true }] } }] },
        { candidates: [{ content: { parts: [{ text: "Check the wristband [" }] } }] },
        {
          candidates: [{ content: { parts: [{ text: "1]." }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 12, thoughtsTokenCount: 5 },
          modelVersion: "gemini-test-001",
        },
      ],
    });
    const cites: RawCitation[] = [];
    const result = await gemini().streamTutor(
      { system: "SYS", history: [], turn: turn("What first?") },
      () => {},
      (c) => cites.push(c),
    );
    const req = seen.at(-1)!;
    expect(req.path).toBe("/models/gemini-test:streamGenerateContent?alt=sse");
    expect(req.headers["x-goog-api-key"]).toBe("g-key");
    expect((req.body.systemInstruction as { parts: { text: string }[] }).parts[0]!.text).toContain("SYS");
    expect((req.body.contents as { role: string }[])[0]!.role).toBe("user");
    expect(result).toMatchObject({
      text: "Check the wristband.",
      model: "gemini-test-001",
      stopReason: "STOP",
      usage: { inputTokens: 80, outputTokens: 17 },
    });
    expect(cites).toEqual([
      { searchResultIndex: 0, citedText: "Check the patient's wristband before any medication." },
    ]);
  });

  it("treats safety blocks as refusals and asks for JSON output", async () => {
    script = () => ({ sse: [{ promptFeedback: { blockReason: "SAFETY" } }] });
    await expect(
      gemini().streamTutor(
        { system: "S", history: [], turn: turn("x") },
        () => {},
        () => {},
      ),
    ).rejects.toBeInstanceOf(RefusalError);
    script = () => ({
      json: {
        candidates: [{ content: { parts: [{ text: '{"answer":"ok","grounded":false}' }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4 },
      },
    });
    const result = await gemini().generateJson({
      feature: "qa_draft",
      system: "S",
      prompt: "p",
      sources,
      schema: z.object({ answer: z.string(), grounded: z.boolean() }),
    });
    expect(result.value).toEqual({ answer: "ok", grounded: false });
    expect(seen.at(-1)!.path).toBe("/models/gemini-test:generateContent");
    expect(seen.at(-1)!.body.generationConfig).toMatchObject({ responseMimeType: "application/json" });
  });
});

describe("pictures sent with a request (ADR 0398)", () => {
  const png = Buffer.from("fake-png-bytes");
  const schema = z.object({ answer: z.string() });

  it("go to OpenAI, Mistral and compatible servers as data URLs after the text", async () => {
    script = () => ({
      json: {
        model: "gpt-test-2026",
        choices: [{ message: { content: '{"answer":"a diagram"}' }, finish_reason: "stop" }],
      },
    });
    const provider = new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk",
      model: "gpt-test",
      baseUrl: base,
    });
    await provider.generateJson({
      feature: "knowledge_picture",
      system: "S",
      prompt: "What does it show?",
      sources: [],
      schema,
      images: [{ mediaType: "image/png", data: png }],
    });
    const user = (seen.at(-1)!.body.messages as { role: string; content: unknown }[])[1]!;
    expect(user.content).toEqual([
      { type: "text", text: "What does it show?" },
      { type: "image_url", image_url: { url: `data:image/png;base64,${png.toString("base64")}` } },
    ]);
  });

  it("go to Gemini inline, and requests without pictures stay as they were", async () => {
    script = () => ({
      json: { candidates: [{ content: { parts: [{ text: '{"answer":"a chart"}' }] }, finishReason: "STOP" }] },
    });
    const gemini = new GeminiProvider({ apiKey: "g-key", model: "gemini-test", baseUrl: base });
    await gemini.generateJson({
      feature: "knowledge_picture",
      system: "S",
      prompt: "p",
      sources: [],
      schema,
      images: [{ mediaType: "image/png", data: png }],
    });
    expect((seen.at(-1)!.body.contents as { parts: unknown[] }[])[0]!.parts).toEqual([
      { text: "p" },
      { inline_data: { mime_type: "image/png", data: png.toString("base64") } },
    ]);
    await gemini.generateJson({ feature: "qa_draft", system: "S", prompt: "p", sources: [], schema });
    expect((seen.at(-1)!.body.contents as { parts: unknown[] }[])[0]!.parts).toEqual([{ text: "p" }]);
  });
});

describe("the mentor with another provider", () => {
  it("answers with course citations through OpenAI", async () => {
    script = () => ({ sse: openAiChunks(["Always check the wristband first [1]."]) });
    const ctx = await createTestApp({
      ai: {
        fallback: { vendor: "openai", apiKey: "sk-test", baseUrl: base, model: "gpt-test" },
        ignoredPlatformSettings: false,
        prices: {},
        effort: "medium",
        dailyTokenBudget: 1e9,
        userRequestsPerMinute: 100,
        agePolicy: false,
      },
    });
    try {
      const owner = await signup(ctx.app);
      const call = (method: "GET" | "POST", url: string, payload?: object) =>
        ctx.app.inject({ method, url, headers: bearer(owner.token), ...(payload ? { payload } : {}) });
      const course = (
        await call("POST", "/v1/courses", { title: "Safe medication", summary: "The five rights." })
      ).json().course;
      const mod = (await call("POST", `/v1/courses/${course.id}/modules`, { title: "Basics" })).json().module;
      const reading = (
        await call("POST", `/v1/modules/${mod.id}/learning-objects`, {
          type: "reading",
          title: "The wristband",
          content: { body: "Always check the wristband before giving medication." },
        })
      ).json().learningObject;
      await call("POST", `/v1/courses/${course.id}/publish`);
      await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
      const conversation = (await call("POST", "/v1/mentor/conversations", { courseId: course.id })).json().conversation
        .id;
      const res = await call("POST", `/v1/mentor/conversations/${conversation}/messages`, {
        text: "What do I check before giving medication?",
      });
      const events = res.body
        .split("\n\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);
      const citation = events.find((e) => e.type === "citation") as Extract<MentorStreamEvent, { type: "citation" }>;
      const done = events.find((e) => e.type === "done") as Extract<MentorStreamEvent, { type: "done" }>;
      expect(citation.citation).toMatchObject({ kind: "reading", learningObjectId: reading.id });
      expect(done.message).toMatchObject({ text: "Always check the wristband first.", grounded: true });
      // Whose account, whose AI (ADR 0109): the owner's companion runs on the organisation's model (here the development fallback).
      const [usage] = await ctx.services
        .sql`select provider, model from ai_usage where tenant_id = ${owner.user.tenantId}`;
      expect(usage).toMatchObject({ provider: "openai", model: "gpt-test-2026" });
    } finally {
      await ctx.close();
    }
  }, 30_000);
});

describe("choosing the development fallback", () => {
  const env = (extra: Record<string, string>) => ({ NODE_ENV: "development", ...extra }) as NodeJS.ProcessEnv;
  it("picks the provider with a key, with a sensible default model", async () => {
    const { loadConfig } = await import("../src/config.js");
    expect(loadConfig(env({ OPENAI_API_KEY: "sk" })).ai.fallback).toMatchObject({
      vendor: "openai",
      apiKey: "sk",
      model: "gpt-5",
    });
    expect(loadConfig(env({ MISTRAL_API_KEY: "m", AI_MODEL: "mistral-small-latest" })).ai.fallback).toMatchObject({
      vendor: "mistral",
      model: "mistral-small-latest",
    });
    expect(
      loadConfig(env({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a", AI_PROVIDER: "gemini" })).ai.fallback,
    ).toMatchObject({ vendor: "gemini", apiKey: "g", model: "gemini-2.5-pro" });
    expect(loadConfig(env({})).ai.fallback?.vendor).toBe("fake");
    expect(() => loadConfig(env({ AI_PROVIDER: "gemini" }))).toThrow(/GEMINI_API_KEY/);
    expect(loadConfig(env({ AI_PRICES: '{"gpt-5":{"input":1.25,"output":10}}' })).ai.prices["gpt-5"]).toEqual({
      input: 1.25,
      output: 10,
      cacheRead: 1.25,
      cacheWrite: 1.25,
    });
  });

  it("has no platform model in production: starts without a key and ignores one that is set", async () => {
    const { loadConfig } = await import("../src/config.js");
    const production = (extra: Record<string, string>) =>
      ({
        NODE_ENV: "production",
        JWT_SECRET: "a-production-secret-of-sufficient-length-0123",
        IDENTITY_PEPPER: "p".repeat(32),
        AUTH_MODE: "standard",
        KMS_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
        CONSOLE_KMS_KEY: Buffer.alloc(32, 8).toString("base64"),
        SMTP_URL: "smtp://mail.example.com:25",
        ...extra,
      }) as NodeJS.ProcessEnv;
    expect(loadConfig(production({})).ai).toMatchObject({ fallback: null, ignoredPlatformSettings: false });
    expect(loadConfig(production({ ANTHROPIC_API_KEY: "sk-ant" })).ai).toMatchObject({
      fallback: null,
      ignoredPlatformSettings: true,
    });
    // A provider without its key no longer stops the start: nothing of it is used.
    expect(loadConfig(production({ AI_PROVIDER: "gemini" })).ai).toMatchObject({
      fallback: null,
      ignoredPlatformSettings: true,
    });
  });
});
