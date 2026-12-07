import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AnthropicProvider, JSON_MAX_TOKENS } from "../src/ai/anthropic.js";
import { InvalidOutputError, RefusalError, searchResultBlocks } from "../src/ai/provider.js";

/**
 * The real provider against recorded-format API responses (no network): checks
 * what we send and that streamed citations are parsed into our shape.
 */
function recorder(respond: (body: Record<string, unknown>) => Response) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(input), headers: new Headers(init?.headers), body });
    return respond(body);
  }) as typeof fetch;
  return { calls, fetchFn };
}

const sse = (events: object[]) =>
  new Response(events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

/** A JSON answer as the streamed events the provider reads. */
const jsonStream = (text: string, stopReason = "end_turn") =>
  sse([
    {
      type: "message_start",
      message: {
        id: "msg_j",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage,
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 30 } },
    { type: "message_stop" },
  ]);

const usage = { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 };

function tutorStream(stopReason = "end_turn") {
  const citation = {
    type: "search_result_location",
    source: "academy:video:lo-1@3500",
    title: "Pods",
    cited_text: "Every pod gets its own IP address.",
    search_result_index: 1,
    start_block_index: 0,
    end_block_index: 1,
  };
  return sse([
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage,
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "", citations: [] } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Each pod has its own IP." } },
    { type: "content_block_delta", index: 0, delta: { type: "citations_delta", citation } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 30 } },
    { type: "message_stop" },
  ]);
}

describe("AnthropicProvider", () => {
  it("streams with search-result citations, a cached system prompt and no refusal fallback (ADR 0516)", async () => {
    const { calls, fetchFn } = recorder(() => tutorStream());
    const provider = new AnthropicProvider({
      apiKey: "test-key",
      model: "claude-opus-5-5",
      effort: "medium",
      fetch: fetchFn,
    });
    const deltas: string[] = [];
    const cited: number[] = [];
    const sources = [
      { title: "Services", uri: "academy:reading:lo-2", text: "Services give pods a stable address." },
      { title: "Pods", uri: "academy:video:lo-1@3500", text: "Every pod gets its own IP address." },
    ];
    const result = await provider.streamTutor(
      {
        system: "SYSTEM",
        history: [
          { role: "user", content: "earlier question" },
          { role: "assistant", content: [{ type: "text", text: "earlier answer" }] },
        ],
        turn: [...searchResultBlocks(sources), { type: "text", text: "Do pods have IPs?" }],
      },
      (d) => deltas.push(d),
      (c) => cited.push(c.searchResultIndex),
    );

    expect(deltas.join("")).toBe("Each pod has its own IP.");
    expect(cited).toEqual([1]);
    expect(result).toMatchObject({
      text: "Each pod has its own IP.",
      citations: [{ searchResultIndex: 1, citedText: "Every pod gets its own IP address." }],
      stopReason: "end_turn",
      model: "claude-opus-5-5",
      usage: { inputTokens: 120, outputTokens: 30, cacheReadTokens: 100, cacheWriteTokens: 0 },
    });

    const [call] = calls;
    expect(call!.url).toContain("/v1/messages");
    expect(call!.headers.get("anthropic-beta") ?? "").not.toContain("server-side-fallback");
    expect(call!.body).not.toHaveProperty("fallbacks");
    expect(call!.body).toMatchObject({
      model: "claude-opus-5-5",
      stream: true,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      system: "SYSTEM",
    });
    const messages = call!.body.messages as { role: string; content: unknown }[];
    expect(messages).toHaveLength(3);
    expect(messages[2]!.content).toEqual([
      {
        type: "search_result",
        source: "academy:reading:lo-2",
        title: "Services",
        content: [{ type: "text", text: "Services give pods a stable address." }],
        citations: { enabled: true },
      },
      {
        type: "search_result",
        source: "academy:video:lo-1@3500",
        title: "Pods",
        content: [{ type: "text", text: "Every pod gets its own IP address." }],
        citations: { enabled: true },
      },
      { type: "text", text: "Do pods have IPs?" },
    ]);
  });

  it("surfaces a refusal as RefusalError", async () => {
    const { fetchFn } = recorder(() => tutorStream("refusal"));
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    await expect(
      provider.streamTutor(
        { system: "s", history: [], turn: [{ type: "text", text: "q" }] },
        () => {},
        () => {},
      ),
    ).rejects.toBeInstanceOf(RefusalError);
  });

  it("requests structured output as a stream with room for long answers, and validates it against the schema", async () => {
    const { calls, fetchFn } = recorder(() =>
      jsonStream(JSON.stringify({ answer: "Yes, ClusterIP.", grounded: true })),
    );
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    const result = await provider.generateJson({
      feature: "qa_draft",
      system: "draft",
      prompt: "Learner's question: which type is internal?",
      sources: [{ title: "Services", uri: "academy:reading:x", text: "ClusterIP is internal." }],
      schema: z.object({ answer: z.string(), grounded: z.boolean() }),
    });
    expect(result.value).toEqual({ answer: "Yes, ClusterIP.", grounded: true });
    const body = calls[0]!.body as {
      stream: boolean;
      max_tokens: number;
      output_config: { format: { type: string } };
      messages: { content: { type: string; citations?: unknown }[] }[];
    };
    expect(body.output_config.format.type).toBe("json_schema");
    // The thinking counts toward the limit: 16,000 cut whole course designs off.
    expect(body).toMatchObject({ stream: true, max_tokens: JSON_MAX_TOKENS });
    // Citations are incompatible with structured output, so search results go in without them.
    expect(body.messages[0]!.content[0]).toMatchObject({ type: "search_result", citations: { enabled: false } });
  });

  it("sends pictures as base64 image blocks before the text (ADR 0398)", async () => {
    const { calls, fetchFn } = recorder(() => jsonStream(JSON.stringify({ answer: "A diagram." })));
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    const png = Buffer.from("fake-png-bytes");
    await provider.generateJson({
      feature: "knowledge_picture",
      system: "s",
      prompt: "What does it show?",
      sources: [],
      schema: z.object({ answer: z.string() }),
      images: [{ mediaType: "image/png", data: png }],
    });
    const content = (calls[0]!.body as { messages: { content: unknown[] }[] }).messages[0]!.content;
    expect(content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
      { type: "text", text: "What does it show?" },
    ]);
  });

  it("takes a call's own effort and sends its stable part first, marked for the cache (ADR 0414)", async () => {
    const { calls, fetchFn } = recorder(() => jsonStream(JSON.stringify({ answer: "ok" })));
    const provider = new AnthropicProvider({
      apiKey: "k",
      model: "claude-sonnet-5-5",
      effort: "medium",
      fetch: fetchFn,
    });
    await provider.generateJson({
      feature: "kit_repair",
      system: "s",
      stable: "Official documentation: …",
      prompt: "Fix it.",
      sources: [],
      schema: z.object({ answer: z.string() }),
      effort: "low",
    });
    const body = calls[0]!.body as { output_config: { effort: string }; messages: { content: unknown[] }[] };
    expect(body.output_config.effort).toBe("low");
    expect(body.messages[0]!.content).toEqual([
      { type: "text", text: "Official documentation: …", cache_control: { type: "ephemeral" } },
      { type: "text", text: "Fix it." },
    ]);
    // Without either, the provider's setting and the prompt alone, as before.
    await provider.generateJson({
      feature: "qa_draft",
      system: "s",
      prompt: "p",
      sources: [],
      schema: z.object({ answer: z.string() }),
    });
    const plain = calls[1]!.body as { output_config: { effort: string }; messages: { content: unknown[] }[] };
    expect(plain.output_config.effort).toBe("medium");
    expect(plain.messages[0]!.content).toEqual([{ type: "text", text: "p" }]);
  });

  it("reports output that does not match the schema as invalid output, not as a client error", async () => {
    const { fetchFn } = recorder(() => jsonStream(JSON.stringify({ answer: 42 })));
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    await expect(
      provider.generateJson({
        feature: "qa_draft",
        system: "s",
        prompt: "p",
        sources: [],
        schema: z.object({ answer: z.string(), grounded: z.boolean() }),
      }),
    ).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it("says an answer stopped at the output limit was cut off, with the limit", async () => {
    const { fetchFn } = recorder(() => jsonStream('{"answer": "A long des', "max_tokens"));
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    const err = await provider
      .generateJson({
        feature: "qa_draft",
        system: "s",
        prompt: "p",
        sources: [],
        schema: z.object({ answer: z.string(), grounded: z.boolean() }),
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidOutputError);
    expect((err as Error).message).toContain(
      `cut off at the model's output limit (${JSON_MAX_TOKENS} tokens, thinking included)`,
    );
  });

  it("asks as text when the API finds the schema too large for structured output", async () => {
    const { calls, fetchFn } = recorder((body) =>
      (body as { output_config?: { format?: unknown } }).output_config?.format
        ? new Response(
            JSON.stringify({
              type: "error",
              error: {
                type: "invalid_request_error",
                message:
                  "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.",
              },
            }),
            { status: 400, headers: { "content-type": "application/json" } },
          )
        : jsonStream(`Here is the design:
${JSON.stringify({ answer: "Revised.", grounded: true })}`),
    );
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    const schema = z.object({ answer: z.string(), grounded: z.boolean() });
    const result = await provider.generateJson({
      feature: "qa_draft",
      system: "s",
      prompt: "Revise it.",
      sources: [],
      schema,
    });
    expect(result.value).toEqual({ answer: "Revised.", grounded: true });
    expect(calls).toHaveLength(2);
    const text = calls[1]!.body as {
      stream: boolean;
      output_config: { format?: unknown };
      messages: { content: { type: string; text?: string }[] }[];
    };
    expect(text.output_config.format).toBeUndefined();
    expect(text.stream).toBe(true);
    expect(text.messages[0]!.content.at(-1)!.text).toContain("matches this JSON Schema");
    // The same schema goes as text right away the next time.
    await provider.generateJson({ feature: "qa_draft", system: "s", prompt: "Again.", sources: [], schema });
    expect(calls).toHaveLength(3);
    expect((calls[2]!.body as { output_config: { format?: unknown } }).output_config.format).toBeUndefined();
  });

  it("doesn't ask again for a text answer cut off at the output limit: another model has to step in", async () => {
    const { calls, fetchFn } = recorder((body) =>
      (body as { output_config?: { format?: unknown } }).output_config?.format
        ? new Response(
            JSON.stringify({
              type: "error",
              error: { type: "invalid_request_error", message: "The compiled grammar is too large." },
            }),
            { status: 400, headers: { "content-type": "application/json" } },
          )
        : jsonStream('{"answer": "Revis', "max_tokens"),
    );
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "medium", fetch: fetchFn });
    const err = await provider
      .generateJson({
        feature: "qa_draft",
        system: "s",
        prompt: "Revise it.",
        sources: [],
        schema: z.object({ answer: z.string(), big: z.boolean() }),
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidOutputError);
    expect((err as Error).message).toContain(`(${JSON_MAX_TOKENS} tokens, thinking included)`);
    expect(calls).toHaveLength(2);
  });
});
