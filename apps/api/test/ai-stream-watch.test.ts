// fixed clock: every wait here runs on vitest's fake timers (vi.useFakeTimers), never on the real clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Breaker, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import { OpenAiCompatibleProvider } from "../src/ai/openai-compatible.js";
import { AiRouter } from "../src/ai/resolver.js";
import type { LlmProvider, TutorRequest, TutorResult } from "../src/ai/provider.js";
import {
  DEFAULT_STREAMING,
  limitsFor,
  StreamStalledError,
  streamingSetting,
  watchedStream,
  type StreamLimits,
} from "../src/ai/stream-watch.js";
import type { Sql } from "../src/db/client.js";

const LIMITS: StreamLimits = { firstOutputMs: 60_000, pauseMs: 30_000 };

const result = (text: string): TutorResult => ({
  content: [{ type: "text", text }],
  text,
  citations: [],
  stopReason: "end_turn",
  model: "m",
  usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Model extends LlmProvider {
  calls: number;
  signals: AbortSignal[];
}

/** A model whose stream does what `run` says; it records how often it was asked and the signal it got. */
const model = (
  run: (req: TutorRequest, onText: (d: string) => void) => Promise<TutorResult>,
  name: LlmProvider["name"] = "compatible",
): Model => {
  const m: Model = {
    name,
    calls: 0,
    signals: [],
    streamTutor: (req, onText) => {
      m.calls++;
      if (req.signal) m.signals.push(req.signal);
      return run(req, onText);
    },
    generateJson: () => Promise.reject(new Error("not used")),
    check: () => Promise.resolve(),
  };
  return m;
};

/** Never sends anything and doesn't listen to its signal either. */
const silent = () => model(() => new Promise<never>(() => {}));
const answering = (text = "Hello") =>
  model(async (_req, onText) => {
    onText(text);
    return result(text);
  }, "anthropic");

const link = (id: string, p: LlmProvider, vendor = "compatible"): RoutedLink =>
  ({
    provider: p,
    link: {
      modelId: id,
      model: `${id}-model`,
      connectionId: `c-${id}`,
      vendor,
      inputPrice: 1,
      outputPrice: 1,
      overBudget: false,
    },
  }) as unknown as RoutedLink;

const req = (signal?: AbortSignal): TutorRequest => ({
  system: "s",
  history: [],
  turn: [{ type: "text", text: "When is the help desk open?" }],
  ...(signal ? { signal } : {}),
});

const routed = (links: RoutedLink[], breaker = new Breaker()) =>
  new RoutedProvider(links, breaker, undefined, { streamLimits: () => LIMITS });

/** The settled value or error of a promise, once the fake clock has run on this far. */
async function settleAfter<T>(p: Promise<T>, ms: number): Promise<{ value?: T; error?: unknown; settled: boolean }> {
  let out: { value?: T; error?: unknown; settled: boolean } = { settled: false };
  p.then(
    (value) => (out = { value, settled: true }),
    (error: unknown) => (out = { error, settled: true }),
  );
  await vi.advanceTimersByTimeAsync(ms);
  return out;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("a streamed answer whose model goes silent (ADR 0544)", () => {
  it("hands over to the next model when the first sends nothing, records it and pauses the silent one", async () => {
    const first = silent();
    const second = answering();
    const breaker = new Breaker();
    const shown: string[] = [];
    const out = await settleAfter(
      routed([link("local", first), link("cloud", second, "anthropic")], breaker).streamTutor(
        req(),
        (d) => shown.push(d),
        () => {},
      ),
      LIMITS.firstOutputMs,
    );
    expect(out.settled).toBe(true);
    const answer = out.value as TutorResult;
    expect(answer.servedBy).toMatchObject({
      modelId: "cloud",
      fellBack: [{ modelId: "local", code: "stream_stalled:first_output", error: "stream_stalled:first_output" }],
    });
    // Only what was delivered counts: the answering model's usage, nothing for the silent one.
    expect(answer.usage).toEqual(result("Hello").usage);
    expect(shown).toEqual(["Hello"]);
    expect(first.signals[0]!.aborted).toBe(true);
    expect(breaker.paused("local")).toBe(true);
  });

  it("doesn't give up before the limit", async () => {
    const second = answering();
    const out = await settleAfter(
      routed([link("local", silent()), link("cloud", second)]).streamTutor(
        req(),
        () => {},
        () => {},
      ),
      LIMITS.firstOutputMs - 1,
    );
    expect(out.settled).toBe(false);
    expect(second.calls).toBe(0);
  });

  it("ends an answer that stopped after its first text, without another model and without late text", async () => {
    let late: ((d: string) => void) | undefined;
    const first = model((_req, onText) => {
      onText("The help");
      late = onText;
      return new Promise<never>(() => {});
    });
    const second = answering();
    const shown: string[] = [];
    const out = await settleAfter(
      routed([link("local", first), link("cloud", second)]).streamTutor(
        req(),
        (d) => shown.push(d),
        () => {},
      ),
      LIMITS.pauseMs,
    );
    expect(out.error).toBeInstanceOf(StreamStalledError);
    expect(out.error).toMatchObject({ code: "stream_stalled", phase: "pause", shown: true });
    expect(second.calls).toBe(0);
    // What the silent model sends after the limit is dropped: nothing arrives twice or out of turn.
    late!(" desk is open");
    expect(shown).toEqual(["The help"]);
  });

  it("lets a slow model that keeps sending run as long as it needs", async () => {
    const slow = model(async (_req, onText) => {
      for (let i = 0; i < 10; i++) {
        await sleep(LIMITS.pauseMs - 1_000);
        onText("x");
      }
      return result("xxxxxxxxxx");
    });
    const out = await settleAfter(
      routed([link("local", slow), link("cloud", answering())]).streamTutor(
        req(),
        () => {},
        () => {},
      ),
      10 * LIMITS.pauseMs,
    );
    expect((out.value as TutorResult).servedBy?.modelId).toBe("local");
  });

  it("counts a sign of life that shows nothing (thinking), and hands over when it stays at that", async () => {
    const thinking = model((r) => {
      r.onProgress?.();
      return new Promise<never>(() => {});
    });
    const second = answering();
    // The first event came at once: the first-output limit no longer applies, the pause does.
    const out = await settleAfter(
      routed([link("local", thinking), link("cloud", second)]).streamTutor(
        req(),
        () => {},
        () => {},
      ),
      LIMITS.pauseMs,
    );
    expect((out.value as TutorResult).servedBy?.fellBack).toEqual([
      expect.objectContaining({ modelId: "local", code: "stream_stalled:pause", error: "stream_stalled:pause" }),
    ]);
  });

  it("leaves the caller's own abort as it was: final, no other model", async () => {
    const first = model(
      (r) =>
        new Promise<never>((_, reject) =>
          r.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
        ),
    );
    const second = answering();
    const ctl = new AbortController();
    const done = routed([link("local", first), link("cloud", second)])
      .streamTutor(
        req(ctl.signal),
        () => {},
        () => {},
      )
      .catch((e: unknown) => e);
    ctl.abort();
    expect(((await done) as Error).name).toBe("AbortError");
    expect(second.calls).toBe(0);
  });

  it("runs without limits where the router has none (as before)", async () => {
    const out = await settleAfter(
      new RoutedProvider([link("local", silent())], new Breaker()).streamTutor(
        req(),
        () => {},
        () => {},
      ),
      60 * 60_000,
    );
    expect(out.settled).toBe(false);
  });

  it("an own server that sends its first piece and then nothing: the watch aborts its connection", async () => {
    let signal: AbortSignal | undefined;
    const encoder = new TextEncoder();
    const fetch = (async (_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "The help" } }] })}\n\n`));
            init.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as unknown as typeof globalThis.fetch;
    const server = new OpenAiCompatibleProvider({
      provider: "compatible",
      model: "llama",
      baseUrl: "https://llm.example.test/v1",
      fetch,
    });
    const shown: string[] = [];
    const out = await settleAfter(
      watchedStream(
        server,
        req(),
        (d) => shown.push(d),
        () => {},
        LIMITS,
      ),
      LIMITS.pauseMs,
    );
    expect(out.error).toMatchObject({ code: "stream_stalled", phase: "pause", shown: true });
    expect(signal?.aborted).toBe(true);
    expect(shown.join("")).toBe("The help");
  });
});

describe("the limits' setting (platform_settings.aiStreaming, ADR 0544)", () => {
  it("takes whole seconds from 10 to 900 and the defaults for anything else", () => {
    expect(streamingSetting(undefined)).toEqual(DEFAULT_STREAMING);
    expect(
      streamingSetting({ cloud: { firstOutputS: 30, pauseS: 5 }, ownServer: { firstOutputS: 901, pauseS: 12.5 } }),
    ).toEqual({
      cloud: { firstOutputS: 30, pauseS: DEFAULT_STREAMING.cloud.pauseS },
      ownServer: DEFAULT_STREAMING.ownServer,
    });
    expect(DEFAULT_STREAMING).toEqual({
      cloud: { firstOutputS: 120, pauseS: 180 },
      ownServer: { firstOutputS: 180, pauseS: 60 },
    });
  });

  it("gives an own server its own limits and every vendor's service the cloud ones", () => {
    expect(limitsFor(DEFAULT_STREAMING, "compatible")).toEqual({ firstOutputMs: 180_000, pauseMs: 60_000 });
    for (const vendor of ["anthropic", "openai", "gemini", "mistral"] as const)
      expect(limitsFor(DEFAULT_STREAMING, vendor)).toEqual({ firstOutputMs: 120_000, pauseMs: 180_000 });
  });

  it("is read from the database once a minute, and its defaults stand in while it can't be read", async () => {
    let reads = 0;
    let fail = false;
    const sql = (async () => {
      reads++;
      if (fail) throw Object.assign(new Error("down"), { code: "57P01" });
      return [{ value: { ownServer: { firstOutputS: 300, pauseS: 45 } } }];
    }) as unknown as Sql;
    const router = new AiRouter({ sql, keys: null as never, effort: "medium", fallback: null });
    expect((await router.streamingSetting()).ownServer).toEqual({ firstOutputS: 300, pauseS: 45 });
    await router.streamingSetting();
    expect(reads).toBe(1);
    fail = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await router.streamingSetting()).toEqual(DEFAULT_STREAMING);
    expect(reads).toBe(2);
  });
});
