// Citations from numbered passages, and the OpenAI and Mistral providers. One part of the AI provider tests;
// Gemini, pictures, the mentor and the development fallback are in ai-providers-gemini.test.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { CitationStream, flattenConversation } from "../src/ai/text-citations.js";
import { OpenAiCompatibleProvider } from "../src/ai/openai-compatible.js";
import {
  InvalidOutputError,
  RefusalError,
  searchResultBlocks,
  type MessageParam,
  type RawCitation,
} from "../src/ai/provider.js";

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

describe("citations from numbered passages", () => {
  it("strips [n] markers while streaming, even when split across chunks, and reports them as citations", () => {
    const out: string[] = [];
    const cites: RawCitation[] = [];
    const s = new CitationStream(
      [
        { title: "A", text: "Alpha first. More." },
        { title: "B", text: "Beta." },
        { title: "C", text: "Gamma." },
      ],
      (d) => out.push(d),
      (c) => cites.push(c),
    );
    for (const piece of ["Check the band ", "[", "1", "]. Then", " the dose [2,", " 3][9]. A [note] stays."])
      s.push(piece);
    const text = s.end();
    expect(text).toBe("Check the band. Then the dose. A [note] stays.");
    expect(out.join("")).toBe(text);
    expect(cites.map((c) => c.searchResultIndex)).toEqual([0, 1, 2]); // [9] doesn't exist: dropped
    expect(cites[0]!.citedText).toBe("Alpha first.");
    expect(s.blocks).toEqual([
      {
        type: "text",
        text: "Check the band",
        citations: [{ type: "search_result_location", search_result_index: 0, cited_text: "Alpha first." }],
      },
      {
        type: "text",
        text: ". Then the dose",
        citations: [
          { type: "search_result_location", search_result_index: 1, cited_text: "Beta." },
          { type: "search_result_location", search_result_index: 2, cited_text: "Gamma." },
        ],
      },
      { type: "text", text: ". A [note] stays." },
    ]);
  });

  it("numbers passages across the whole conversation and replays answers with their markers", () => {
    const history: MessageParam[] = [
      { role: "user", content: turn("First question") },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hidden", signature: "x" },
          {
            type: "text",
            text: "Use the wristband",
            citations: [
              {
                type: "search_result_location",
                search_result_index: 0,
                cited_text: "",
                source: "",
                title: "",
                start_block_index: 0,
                end_block_index: 0,
              },
            ],
          },
          { type: "text", text: "." },
        ],
      } as unknown as MessageParam,
    ];
    const { turns, passages } = flattenConversation(history, turn("Second question"));
    expect(passages.map((p) => p.title)).toEqual(["Five rights", "Doses", "Five rights", "Doses"]);
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user"]);
    // The sources go in a block of their own, the question stays the turn's text (ADR 0510).
    expect(turns[0]!.blocks![0]).toContain("[1] Five rights\nCheck the patient's wristband");
    expect(turns[0]!.text).toBe("First question");
    expect(turns[1]!.text).toBe("Use the wristband[1].");
    expect(turns[2]!.blocks![0]).toContain("[3] Five rights");
    expect(turns[2]!.text).toBe("Second question");
  });
});

describe("OpenAI and Mistral", () => {
  const openai = () =>
    new OpenAiCompatibleProvider({ provider: "openai", apiKey: "sk-test", model: "gpt-test", baseUrl: base });

  it("streams a cited answer with usage", async () => {
    script = () => ({ sse: openAiChunks(["Check the wrist", "band first [", "1]. Then the dose [2]."]) });
    const deltas: string[] = [];
    const cites: RawCitation[] = [];
    const result = await openai().streamTutor(
      { system: "SYS", history: [], turn: turn("What first?") },
      (d) => deltas.push(d),
      (c) => cites.push(c),
    );
    const req = seen.at(-1)!;
    expect(req.path).toBe("/chat/completions");
    expect(req.headers.authorization).toBe("Bearer sk-test");
    expect(req.body).toMatchObject({
      model: "gpt-test",
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 16000,
    });
    const messages = req.body.messages as { role: string; content: string | { text: string }[] }[];
    expect(messages[0]!.content).toContain("SYS");
    expect(messages[0]!.content).toContain("square brackets");
    const parts = (messages[1]!.content as { text: string }[]).map((p) => p.text);
    expect(parts[0]).toContain("[2] Doses");
    expect(parts[1]).toBe("What first?");
    expect(result.text).toBe("Check the wristband first. Then the dose.");
    expect(deltas.join("")).toBe(result.text);
    expect(cites.map((c) => c.searchResultIndex)).toEqual([0, 1]);
    expect(result).toMatchObject({
      model: "gpt-test-2026",
      stopReason: "stop",
      usage: { inputTokens: 100, outputTokens: 30, cacheReadTokens: 20, cacheWriteTokens: 0 },
    });
    // Stored in the neutral format, so the next turn (with any provider) replays it.
    expect(JSON.stringify(result.content)).toContain('"search_result_index":1');
  });

  it("maps content filtering and refusals to RefusalError, and API errors to a clear message", async () => {
    script = () => ({ sse: openAiChunks(["I can't"], { finish: "content_filter" }) });
    await expect(
      openai().streamTutor(
        { system: "S", history: [], turn: turn("x") },
        () => {},
        () => {},
      ),
    ).rejects.toBeInstanceOf(RefusalError);
    script = () => ({ status: 401, json: { error: { message: "Incorrect API key provided" } } });
    await expect(
      openai().streamTutor(
        { system: "S", history: [], turn: turn("x") },
        () => {},
        () => {},
      ),
    ).rejects.toThrow(/openai request failed \(401\): Incorrect API key/);
  });

  it("returns schema-checked JSON, asking once more when the first reply doesn't fit", async () => {
    const schema = z.object({ answer: z.string(), grounded: z.boolean() });
    let n = 0;
    script = () => ({
      json: {
        model: "gpt-test-2026",
        choices: [
          {
            message: {
              content: n++ === 0 ? '{"answer": 42}' : '```json\n{"answer":"Check the wristband","grounded":true}\n```',
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 10 },
      },
    });
    const result = await openai().generateJson({
      feature: "qa_draft",
      system: "SYS",
      prompt: "Draft it",
      sources,
      schema,
    });
    expect(result.value).toEqual({ answer: "Check the wristband", grounded: true });
    expect(result.usage).toMatchObject({ inputTokens: 100, outputTokens: 20 });
    const retry = seen.at(-1)!.body;
    expect(retry.response_format).toEqual({ type: "json_object" });
    const msgs = retry.messages as { role: string; content: string }[];
    expect(msgs[0]!.content).toContain('"grounded"'); // the JSON Schema is in the instructions
    expect(msgs.at(-1)!.content).toMatch(/did not match the schema \(answer: /);

    script = () => ({ json: { choices: [{ message: { content: "not json" }, finish_reason: "stop" }] } });
    await expect(
      openai().generateJson({ feature: "qa_draft", system: "S", prompt: "p", sources: [], schema }),
    ).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it("asks OpenAI with a call's reasoning effort and its stable part first, and without the effort from then on when a model refuses it (ADR 0414)", async () => {
    const schema = z.object({ answer: z.string() });
    const ok = {
      json: {
        model: "gpt-test-2026",
        choices: [{ message: { content: '{"answer":"ok"}' }, finish_reason: "stop" }],
        usage: { prompt_tokens: 50, completion_tokens: 10 },
      },
    };
    script = () => ok;
    const provider = new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-effort",
      baseUrl: base,
    });
    await provider.generateJson({
      feature: "kit_review",
      system: "S",
      stable: "PAGES",
      prompt: "Check it.",
      sources: [],
      schema,
      effort: "xhigh",
    });
    expect(seen.at(-1)!.body).toMatchObject({ reasoning_effort: "high" });
    expect((seen.at(-1)!.body.messages as { content: unknown }[])[1]!.content).toEqual([
      { type: "text", text: "PAGES" },
      { type: "text", text: "Check it." },
    ]);

    // A model without reasoning says so; the call goes again without it, and later calls leave it out.
    const plain = new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-plain",
      baseUrl: base,
    });
    script = (req) =>
      req.body.reasoning_effort
        ? {
            status: 400,
            json: { error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model." } },
          }
        : ok;
    const before = seen.length;
    expect(
      (
        await plain.generateJson({
          feature: "kit_claims",
          system: "S",
          prompt: "p",
          sources: [],
          schema,
          effort: "low",
        })
      ).value,
    ).toEqual({ answer: "ok" });
    await plain.generateJson({ feature: "kit_claims", system: "S", prompt: "p", sources: [], schema, effort: "low" });
    expect(seen.slice(before).map((s) => "reasoning_effort" in s.body)).toEqual([true, false, false]);

    // Mistral knows no reasoning effort: never sent.
    script = () => ok;
    await new OpenAiCompatibleProvider({
      provider: "mistral",
      apiKey: "m",
      model: "mistral-test",
      baseUrl: base,
    }).generateJson({ feature: "kit_claims", system: "S", prompt: "p", sources: [], schema, effort: "low" });
    expect(seen.at(-1)!.body).not.toHaveProperty("reasoning_effort");
  });

  it("asks OpenAI with the effort set for its model or task, below a call's own, also when it streams (ADR 0416)", async () => {
    const schema = z.object({ answer: z.string() });
    script = () => ({
      json: { model: "gpt-test-2026", choices: [{ message: { content: '{"answer":"ok"}' }, finish_reason: "stop" }] },
    });
    const set = new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-set",
      baseUrl: base,
      effort: "max",
    });
    await set.generateJson({ feature: "qa_draft", system: "S", prompt: "p", sources: [], schema });
    expect(seen.at(-1)!.body).toMatchObject({ reasoning_effort: "high" });
    await set.generateJson({ feature: "kit_claims", system: "S", prompt: "p", sources: [], schema, effort: "low" });
    expect(seen.at(-1)!.body).toMatchObject({ reasoning_effort: "low" });
    // Nothing set: OpenAI keeps its own default.
    await new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-unset",
      baseUrl: base,
    }).generateJson({ feature: "qa_draft", system: "S", prompt: "p", sources: [], schema });
    expect(seen.at(-1)!.body).not.toHaveProperty("reasoning_effort");

    script = () => ({ sse: openAiChunks(["Hi."]) });
    await set.streamTutor(
      { system: "S", history: [], turn: turn("Hello") },
      () => {},
      () => {},
    );
    expect(seen.at(-1)!.body).toMatchObject({ stream: true, reasoning_effort: "high" });
    // A streaming model that refuses it is asked again without it.
    const plain = new OpenAiCompatibleProvider({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-plain-stream",
      baseUrl: base,
      effort: "low",
    });
    script = (req) =>
      req.body.reasoning_effort
        ? {
            status: 400,
            json: { error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model." } },
          }
        : { sse: openAiChunks(["Hi."]) };
    expect(
      (
        await plain.streamTutor(
          { system: "S", history: [], turn: turn("Hello") },
          () => {},
          () => {},
        )
      ).text,
    ).toBe("Hi.");
    expect(seen.at(-1)!.body).not.toHaveProperty("reasoning_effort");
  });

  it("speaks the same protocol to Mistral, with max_tokens", async () => {
    script = () => ({ sse: openAiChunks(["Bonjour [1]."]) });
    const mistral = new OpenAiCompatibleProvider({
      provider: "mistral",
      apiKey: "m-key",
      model: "mistral-test",
      baseUrl: base,
    });
    const result = await mistral.streamTutor(
      { system: "S", history: [], turn: turn("Salut") },
      () => {},
      () => {},
    );
    expect(result.text).toBe("Bonjour.");
    expect(seen.at(-1)!.body).toMatchObject({ max_tokens: 16000 });
    expect(seen.at(-1)!.body).not.toHaveProperty("stream_options");
    expect(mistral.name).toBe("mistral");
  });
});
