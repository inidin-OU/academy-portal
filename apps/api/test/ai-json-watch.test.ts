// fixed clock: the waits run on vitest's fake timers (vi.useFakeTimers); only the HTTP case waits 300 ms of real time for a real socket.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AnthropicProvider } from "../src/ai/anthropic.js";
import { OpenAiCompatibleProvider } from "../src/ai/openai-compatible.js";
import { jsonSignal, type JsonRequest, type JsonResult, type LlmProvider } from "../src/ai/provider.js";
import { Breaker, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import { CallTimeoutError, DEFAULT_JSON_TOTAL_MS, watchedJson, type StreamLimits } from "../src/ai/stream-watch.js";
import { recordOrgUsage } from "../src/commons/org-courses.js";
import { recordPlatformUsage } from "../src/commons/store.js";
import type { Sql } from "../src/db/client.js";
import { timedOut } from "../src/knowledge/analysis-limits.js";

/**
 * Time limits for whole JSON calls (ADR 0545): Anthropic streams its JSON, and the SDK's timeout
 * holds only until the headers, so the router's watch ends the call: in all, and when the stream
 * goes silent. A call past its limit is a failure: the model pauses and the next one answers.
 */

const SILENCE: StreamLimits = { firstOutputMs: 60_000, pauseMs: 30_000 };
const schema = z.object({ ok: z.boolean() });
const req = (extra: Partial<JsonRequest<{ ok: boolean }>> = {}): JsonRequest<{ ok: boolean }> => ({
  feature: "kit_write",
  system: "s",
  prompt: "p",
  sources: [],
  schema,
  ...extra,
});
const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
const answer = <T>(model = "m2"): JsonResult<T> => ({ value: { ok: true } as T, model, usage, stopReason: "end_turn" });

const event = (e: Record<string, unknown>) => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`;
const messageStart = event({
  type: "message_start",
  message: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  },
});
const blockStart = event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
const delta = (text: string) => event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
const finish = [
  event({ type: "content_block_stop", index: 0 }),
  event({
    type: "message_delta",
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 5 },
  }),
  event({ type: "message_stop" }),
].join("");

/**
 * Anthropic's stream as `script` writes it: the headers at once, then its pieces at the given
 * seconds (fake time); the body errors when its fetch signal aborts, like a real fetch.
 */
function anthropicStream(script: { at: number; text: string }[], close = false) {
  const signals: AbortSignal[] = [];
  const fetchFn = (async (_url: unknown, init?: RequestInit) => {
    const signal = init!.signal!;
    signals.push(signal);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const send = (t: string) => c.enqueue(new TextEncoder().encode(t));
        const timers = script.map((s) => setTimeout(() => send(s.text), s.at * 1000));
        if (close) setTimeout(() => c.close(), (script.at(-1)?.at ?? 0) * 1000 + 1);
        signal.addEventListener(
          "abort",
          () => {
            timers.forEach(clearTimeout);
            c.error(signal.reason);
          },
          { once: true },
        );
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
  const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "high", fetch: fetchFn });
  return { provider, signals };
}

/** A model that answers after `ms` (or never) and doesn't listen to its signal. */
const slow = (ms: number | null, name: LlmProvider["name"] = "compatible") => {
  const m = {
    name,
    calls: 0,
    signals: [] as AbortSignal[],
    streamTutor: () => Promise.reject(new Error("not used")),
    check: () => Promise.resolve(),
    generateJson: <T>(r: JsonRequest<T>) => {
      m.calls++;
      if (r.signal) m.signals.push(r.signal);
      return new Promise<JsonResult<T>>((resolve) => {
        if (ms !== null) setTimeout(() => resolve(answer<T>("late")), ms);
      });
    },
  };
  return m;
};

const answering = () => {
  const m = {
    name: "compatible" as const,
    calls: 0,
    streamTutor: () => Promise.reject(new Error("not used")),
    check: () => Promise.resolve(),
    generateJson: async <T>() => {
      m.calls++;
      return answer<T>();
    },
  };
  return m;
};

const link = (
  modelId: string,
  provider: LlmProvider,
  vendor: "anthropic" | "compatible" = "compatible",
): RoutedLink => ({
  link: { modelId, vendor, model: modelId } as RoutedLink["link"],
  provider,
});
const chain = (links: RoutedLink[], breaker = new Breaker()) =>
  new RoutedProvider(links, breaker, [], { streamLimits: () => SILENCE });

const settled = <T>(p: Promise<T>) => {
  const state = { done: false, value: undefined as T | undefined, error: undefined as unknown };
  p.then(
    (v) => ((state.done = true), (state.value = v)),
    (e) => ((state.done = true), (state.error = e)),
  );
  return state;
};

afterEach(() => vi.useRealTimers());

describe("Anthropic JSON under the watch", () => {
  it("a stream that stops after its first event: the pause ends it, the next model answers", async () => {
    vi.useFakeTimers();
    const { provider, signals } = anthropicStream([{ at: 0, text: messageStart }]);
    const second = answering();
    const breaker = new Breaker();
    const state = settled(
      chain([link("a", provider, "anthropic"), link("b", second)], breaker).generateJson(req({ timeoutMs: 600_000 })),
    );
    await vi.advanceTimersByTimeAsync(29_000);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(state.done).toBe(true);
    expect(state.value?.model).toBe("m2");
    expect(state.value?.servedBy?.fellBack).toEqual([
      expect.objectContaining({ modelId: "a", code: "call_timeout:pause", error: "call_timeout:pause" }),
    ]);
    expect(signals[0]!.aborted).toBe(true);
    expect(breaker.paused("a")).toBe(true);
    expect(second.calls).toBe(1);
  });

  it("a stream that keeps trickling: the whole call's limit ends it", async () => {
    vi.useFakeTimers();
    const script = [{ at: 0, text: messageStart + blockStart }];
    for (let s = 20; s <= 600; s += 20) script.push({ at: s, text: delta(" ") });
    const { provider } = anthropicStream(script);
    const state = settled(chain([link("a", provider, "anthropic")]).generateJson(req({ timeoutMs: 120_000 })));
    await vi.advanceTimersByTimeAsync(120_001);
    expect(state.error).toBeInstanceOf(CallTimeoutError);
    expect(state.error).toMatchObject({ code: "call_timeout", phase: "total" });
  });

  it("a slow but lively stream runs past three minutes to its answer", async () => {
    vi.useFakeTimers();
    const pieces = ['{"ok"', ": ", "true", "}"];
    const script = [{ at: 0, text: messageStart + blockStart }];
    for (let s = 20; s <= 240; s += 20) script.push({ at: s, text: delta(s <= 80 ? pieces[s / 20 - 1]! : "") });
    script.push({ at: 250, text: finish });
    const { provider } = anthropicStream(script, true);
    const state = settled(chain([link("a", provider, "anthropic")]).generateJson(req({ timeoutMs: 600_000 })));
    await vi.advanceTimersByTimeAsync(251_000);
    expect(state.error).toBeUndefined();
    expect(state.value?.value).toEqual({ ok: true });
  });

  it("no headers at all: the first-output limit ends it, not the SDK's three tries", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchFn = ((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        signals.push(init!.signal!);
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
      })) as typeof fetch;
    const provider = new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "high", fetch: fetchFn });
    const state = settled(chain([link("a", provider, "anthropic")]).generateJson(req({ timeoutMs: 180_000 })));
    await vi.advanceTimersByTimeAsync(SILENCE.firstOutputMs - 1);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(state.error).toMatchObject({ code: "call_timeout", phase: "first_output" });
    expect(signals).toHaveLength(1);
  });
});

describe("the watch for every provider", () => {
  it("an answer after the limit is dropped; the next model's stands", async () => {
    vi.useFakeTimers();
    const first = slow(200_000);
    const second = answering();
    const state = settled(chain([link("a", first), link("b", second)]).generateJson(req({ timeoutMs: 100_000 })));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(state.value?.model).toBe("m2");
    expect(state.value?.servedBy?.fellBack).toEqual([
      expect.objectContaining({ modelId: "a", code: "call_timeout:total", error: "call_timeout:total" }),
    ]);
    expect(first.signals[0]!.aborted).toBe(true);
  });

  it("without timeoutMs a call gets ten minutes", async () => {
    vi.useFakeTimers();
    const state = settled(chain([link("a", slow(null))]).generateJson(req()));
    await vi.advanceTimersByTimeAsync(DEFAULT_JSON_TOTAL_MS - 1);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(state.error).toMatchObject({ code: "call_timeout", phase: "total" });
  });

  it("a provider that answers JSON in one piece has no silence limit, only the whole call's", async () => {
    vi.useFakeTimers();
    const state = settled(watchedJson(slow(5 * 60_000), req({ timeoutMs: 600_000 }), SILENCE));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(state.value?.model).toBe("late");
  });

  it("the caller giving up stays final: no other model is asked", async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    const first = {
      ...answering(),
      generateJson: <T>(r: JsonRequest<T>) =>
        new Promise<JsonResult<T>>((_, reject) =>
          r.signal!.addEventListener("abort", () => reject(Object.assign(new Error("x"), { name: "AbortError" })), {
            once: true,
          }),
        ),
    };
    const second = answering();
    const state = settled(chain([link("a", first), link("b", second)]).generateJson(req({ signal: caller.signal })));
    caller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.error).toMatchObject({ name: "AbortError" });
    expect(second.calls).toBe(0);
  });

  it("the provider's signal: the caller's and its own limit, whichever ends first", () => {
    expect(jsonSignal({})).toBeUndefined();
    const own = new AbortController();
    expect(jsonSignal({ signal: own.signal })).toBe(own.signal);
    const both = jsonSignal({ signal: own.signal, timeoutMs: 60_000 })!;
    own.abort();
    expect(both.aborted).toBe(true);
  });

  it("the knowledge analysis counts the watch's limit as a time limit", () => {
    expect(timedOut(new CallTimeoutError("pause"))).toBe(true);
    expect(timedOut(new Error("other"))).toBe(false);
  });
});

describe("OpenAI-compatible under the watch", () => {
  let server: Server | null = null;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = null;
  });

  it("a server that sends its headers and then nothing: the chain moves on", async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write("{");
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    const second = answering();
    const out = await chain([
      link("a", new OpenAiCompatibleProvider({ provider: "compatible", model: "m", baseUrl: base })),
      link("b", second),
    ]).generateJson(req({ timeoutMs: 300 }));
    expect(out.servedBy?.fellBack).toEqual([
      expect.objectContaining({ modelId: "a", code: "call_timeout:total", error: "call_timeout:total" }),
    ]);
  });
});

describe("the factory's usage record keeps how long a call took", () => {
  /** A stand-in for the database: keeps the values of the one insert. */
  const capture = () => {
    const seen: unknown[][] = [];
    const sql = ((_: TemplateStringsArray, ...values: unknown[]) => (
      seen.push(values),
      Promise.resolve([])
    )) as unknown as Sql;
    return { sql, seen };
  };
  const call = { feature: "kit_write", purpose: "chat.studio.blocks", model: "m", inputTokens: 10, outputTokens: 5 };

  it("an organisation's call", async () => {
    const { sql, seen } = capture();
    await recordOrgUsage(sql, { ...call, tenantId: "t", userId: null, latencyMs: 4321 });
    await recordOrgUsage(sql, { ...call, tenantId: "t", userId: null });
    const at = seen[0]!.indexOf(4321);
    expect(at).toBeGreaterThan(0);
    expect(seen[1]![at]).toBe(0);
  });

  it("the platform's call", async () => {
    const { sql, seen } = capture();
    await recordPlatformUsage(sql, { ...call, provider: "platform", latencyMs: 4321 });
    await recordPlatformUsage(sql, { ...call, provider: "platform" });
    const at = seen[0]!.indexOf(4321);
    expect(at).toBeGreaterThan(0);
    expect(seen[1]![at]).toBe(0);
  });
});
