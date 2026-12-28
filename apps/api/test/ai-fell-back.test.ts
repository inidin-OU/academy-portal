import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { recordAudio, RoutedSpeech, type AudioServed } from "../src/ai/audio.js";
import type { ChainLink } from "../src/ai/connections.js";
import { fellBackRow } from "../src/ai/fell-back.js";
import { AiGateway } from "../src/ai/gateway.js";
import { InvalidOutputError, type FellBack, type JsonRequest, type LlmProvider } from "../src/ai/provider.js";
import { Breaker, fallbackCode, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import { CallTimeoutError, StreamStalledError } from "../src/ai/stream-watch.js";
import { recordOrgUsage } from "../src/commons/org-courses.js";
import { recordPlatformUsage } from "../src/commons/store.js";
import { createSql } from "../src/db/client.js";
import { ProviderError } from "../src/integrations/http.js";

/**
 * A call's fallbacks are kept with its usage record as codes (ADR 0546): which models were given up
 * before the answering one and why, never the provider's words.
 */

/** Words a provider might send back that must never reach the record. */
const QUOTED = "your prompt was: the learner's secret question";

describe("the code of why a model was given up", () => {
  it("names the limits a watch struck", () => {
    expect(fallbackCode(new StreamStalledError("first_output", false))).toBe("stream_stalled:first_output");
    expect(fallbackCode(new StreamStalledError("pause", false))).toBe("stream_stalled:pause");
    expect(fallbackCode(new CallTimeoutError("total"))).toBe("call_timeout:total");
    expect(fallbackCode(new CallTimeoutError("pause"))).toBe("call_timeout:pause");
  });

  it("names the HTTP status exactly, a rate limit and an account out of credit by name", () => {
    expect(fallbackCode(new ProviderError("anthropic", 529, QUOTED))).toBe("http_529");
    expect(fallbackCode(new ProviderError("openai", 401, QUOTED))).toBe("http_401");
    expect(fallbackCode(Object.assign(new Error(QUOTED), { status: 429 }))).toBe("rate_limited");
    expect(fallbackCode(Object.assign(new Error(QUOTED), { status: 402 }))).toBe("no_credit:payment_required");
    expect(fallbackCode(Object.assign(new Error(QUOTED), { status: 429, code: "insufficient_quota" }))).toBe(
      "no_credit:insufficient_quota",
    );
  });

  it("names what said the account is out of credit, by the vendor's code before its words", () => {
    // Anthropic's SDK: the inner type on the error, the whole answer in `error`.
    const anthropic = Object.assign(new Error(QUOTED), {
      status: 402,
      type: "billing_error",
      error: { type: "error", error: { type: "billing_error", message: QUOTED } },
    });
    expect(fallbackCode(anthropic)).toBe("no_credit:billing_error");
    expect(fallbackCode({ status: 400, message: "Your credit balance is too low" })).toBe("no_credit:credit_balance");
    // A bare "billing" in another error is no lack of credit.
    expect(fallbackCode(new ProviderError("anthropic", 400, "see the billing page for the model's terms"))).toBe(
      "http_400",
    );
    // Never the provider's words: a cause is a fixed name, short enough for the outage log.
    expect(fallbackCode(anthropic)).toMatch(/^[a-z][a-z0-9_]{0,31}(:[a-z_]{1,32})?$/);
  });

  it("names a connection that broke, a wrong answer, and anything else", () => {
    expect(fallbackCode(Object.assign(new Error(QUOTED), { code: "ECONNRESET" }))).toBe("network");
    expect(fallbackCode(Object.assign(new TypeError(QUOTED), { cause: { code: "UND_ERR_SOCKET" } }))).toBe("network");
    expect(fallbackCode(new DOMException(QUOTED, "TimeoutError"))).toBe("network");
    expect(fallbackCode(new InvalidOutputError(QUOTED))).toBe("invalid_output");
    expect(fallbackCode(new Error(QUOTED))).toBe("error");
    expect(fallbackCode(Object.assign(new Error(QUOTED), { status: 0 }))).toBe("error");
  });
});

/** A provider that answers, or always fails with an HTTP status whose message quotes the input. */
const provider = (name: string, status?: number): LlmProvider =>
  ({
    name,
    generateJson: async <T>(req: JsonRequest<T>) => {
      if (status) throw new ProviderError(name, status, QUOTED);
      return {
        value: req.schema.parse({ ok: true }),
        model: `${name}-model`,
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        stopReason: "end_turn",
      };
    },
  }) as unknown as LlmProvider;

const link = (id: string, p: LlmProvider): RoutedLink =>
  ({
    provider: p,
    link: {
      modelId: id,
      model: `${id}-model`,
      vendor: "anthropic",
      connectionId: `c-${id}`,
      inputPrice: 1,
      outputPrice: 1,
      overBudget: false,
    },
  }) as unknown as RoutedLink;

const req = {
  feature: "kit_plan",
  system: "",
  prompt: "",
  sources: [],
  schema: z.object({ ok: z.boolean() }),
} as JsonRequest<{ ok: boolean }>;

describe("a routed call names what it fell back from", () => {
  it("gives each model given up its connection, vendor, model and code; the record keeps no words", async () => {
    const routed = new RoutedProvider([link("a", provider("a", 503)), link("b", provider("b"))], new Breaker(), [1]);
    const out = await routed.generateJson(req);
    expect(out.servedBy?.fellBack).toEqual([
      {
        modelId: "a",
        connectionId: "c-a",
        vendor: "anthropic",
        model: "a-model",
        code: "http_503",
        error: expect.stringContaining("HTTP 503"),
      },
    ]);
    const row = fellBackRow(out.servedBy?.fellBack);
    expect(row).toEqual([
      { modelId: "a", connectionId: "c-a", vendor: "anthropic", model: "a-model", code: "http_503" },
    ]);
    expect(JSON.stringify(row)).not.toContain("secret");
  });

  it("counts a paused model asked last that fails too once, by what it failed at", async () => {
    const breaker = new Breaker();
    breaker.trip("a", { status: 500 });
    breaker.trip("b", { status: 500 });
    // a and b paused: c first, then a, then b.
    const routed = new RoutedProvider(
      [link("a", provider("a", 503)), link("b", provider("b")), link("c", provider("c", 500))],
      breaker,
      [1],
    );
    const out = await routed.generateJson(req);
    expect(out.servedBy?.modelId).toBe("b");
    expect(out.servedBy?.fellBack?.map((f) => [f.modelId, f.code])).toEqual([
      ["c", "http_500"],
      ["a", "http_503"],
    ]);
  });

  it("has nothing to keep when the first model answered", async () => {
    const out = await new RoutedProvider([link("x", provider("x"))], new Breaker(), [1]).generateJson(req);
    expect(out.servedBy?.fellBack).toBeUndefined();
    expect(fellBackRow(out.servedBy?.fellBack)).toBeNull();
  });
});

describe("speech names what it fell back from", () => {
  const server = createServer((r, res) => {
    if (r.url?.startsWith("/down/")) return void res.writeHead(503).end(QUOTED);
    if (r.url?.endsWith("/audio/speech"))
      return void res.writeHead(200, { "content-type": "audio/mpeg" }).end(Buffer.from("ID3 spoken"));
    res.writeHead(404).end();
  });
  let base = "";
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const speaker = (id: string, path: string): ChainLink => ({
    modelId: `m-${id}`,
    connectionId: `c-${id}`,
    vendor: "compatible",
    apiKey: "k",
    endpoint: `${base}/${path}/v1`,
    model: `${id}-tts`,
    inputPrice: null,
    outputPrice: null,
    cacheReadPrice: null,
    cacheWritePrice: null,
    voice: "anna",
    effort: null,
    overBudget: false,
  });

  it("hands the speech model given up to the cost record, and none when the first read", async () => {
    const seen: AudioServed[] = [];
    const chain = new RoutedSpeech(
      [speaker("1", "down"), speaker("2", "up")],
      new Breaker(),
      "speech.lesson",
      (s) => void seen.push(s),
    );
    await chain.speak("Guten Tag.");
    expect(seen[0]).toMatchObject({ modelId: "m-2" });
    expect(fellBackRow(seen[0]!.fellBack)).toEqual([
      { modelId: "m-1", connectionId: "c-1", vendor: "compatible", model: "1-tts", code: "http_503" },
    ]);
    const fine = new RoutedSpeech([speaker("3", "up")], new Breaker(), "speech.lesson", (s) => void seen.push(s));
    await fine.speak("Guten Tag.");
    expect(seen[1]!.fellBack).toBeUndefined();
  });
});

describe("the usage record keeps the fallbacks (ADR 0546)", () => {
  const sql = createSql(process.env.DATABASE_URL!, { max: 1 });
  const feature = `fb_${randomBytes(4).toString("hex")}`;
  let tenantId = "";
  const given: FellBack[] = [
    { modelId: "m-a", connectionId: "c-a", vendor: "anthropic", model: "a-model", code: "http_529", error: QUOTED },
  ];
  const kept = [{ modelId: "m-a", connectionId: "c-a", vendor: "anthropic", model: "a-model", code: "http_529" }];
  const served = (fellBack?: FellBack[]) => ({
    modelId: "00000000-0000-4000-8000-0000000000b1",
    connectionId: "00000000-0000-4000-8000-0000000000c1",
    inputPrice: 1,
    outputPrice: 2,
    ...(fellBack ? { fellBack } : {}),
  });
  const rows = async () =>
    (
      await sql<{ fellBack: unknown; costEur: string | null }[]>`
      select fell_back, cost_eur from ai_usage where feature = ${feature} order by id`
    ).map((r) => r.fellBack);

  beforeAll(async () => {
    const [t] = await sql<{ id: string }[]>`
      insert into tenants (slug, name) values (${`fb-${randomBytes(4).toString("hex")}`}, 'Fallback record') returning id`;
    tenantId = t!.id;
  });
  afterAll(async () => {
    await sql`delete from ai_usage where feature = ${feature}`;
    await sql`delete from tenants where id = ${tenantId}`;
    await sql.end();
  });

  it("through the gateway, the factory of an organisation and of the platform, and speech", async () => {
    const gateway = new AiGateway(null as never, null as never, sql, null as never, null as never);
    const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const call = { feature, purpose: "chat.default" as const, model: "b-model", inputTokens: 10, outputTokens: 5 };
    for (const fellBack of [given, undefined]) {
      await gateway.record({
        tenantId,
        userId: null,
        feature,
        provider: "anthropic",
        model: "b-model",
        usage,
        latencyMs: 1,
        stopReason: null,
        servedBy: { ...served(fellBack), cacheReadPrice: null, cacheWritePrice: null },
      });
      await recordOrgUsage(sql, { ...call, tenantId, userId: null, servedBy: served(fellBack) });
      await recordPlatformUsage(sql, { ...call, provider: "platform", servedBy: served(fellBack) });
      await recordAudio(sql, {
        tenantId,
        userId: null,
        feature,
        purpose: "speech.lesson",
        platform: false,
        served: {
          ...served(fellBack),
          model: "b-tts",
          vendor: "openai",
          costEur: 0.01,
          characters: 10,
        } as AudioServed,
      });
    }
    expect(await rows()).toEqual([kept, kept, kept, kept, null, null, null, null]);
  });

  it("books the answer once, at the answering model's prices only", async () => {
    const [row] = await sql<{ costEur: string; n: number }[]>`
      select (array_agg(cost_eur order by id))[1]::text as cost_eur, count(*)::int as n from ai_usage where feature = ${feature}`;
    // 10 input tokens at 1 € and 5 output at 2 € per million: the given-up model added nothing.
    expect(Number(row!.costEur)).toBeCloseTo(20 / 1_000_000, 12);
    expect(row!.n).toBe(8);
  });

  it("holds only a list", async () => {
    const wrong = sql`
      insert into ai_usage (tenant_id, feature, provider, model, fell_back)
      values (${tenantId}, ${feature}, 'x', 'x', ${sql.json({ code: "error" } as never)})`;
    await expect(wrong).rejects.toMatchObject({ code: "23514", constraint_name: "ai_usage_fell_back_array" });
  });
});
