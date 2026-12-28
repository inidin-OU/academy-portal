import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Breaker, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import {
  attemptsOf,
  failureText,
  InvalidOutputError,
  ResourcesExhaustedError,
  type JsonRequest,
  type LlmProvider,
} from "../src/ai/provider.js";
import { parseJsonReply } from "../src/ai/text-citations.js";

/** A provider that answers, or fails with an HTTP status (`times` times, or always). */
const provider = (name: string, fails?: number, times = Infinity): LlmProvider => {
  let failed = 0;
  return {
    name,
    generateJson: async <T>(req: JsonRequest<T>) => {
      if (fails && failed < times) {
        failed++;
        throw Object.assign(new Error(`${name} is busy`), { status: fails });
      }
      return {
        value: req.schema.parse({ ok: true }),
        model: `${name}-model`,
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        stopReason: "end_turn",
      };
    },
  } as unknown as LlmProvider;
};

const quick = [1, 1, 1];

const link = (id: string, p: LlmProvider): RoutedLink =>
  ({
    provider: p,
    link: {
      modelId: id,
      model: `${id}-model`,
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

describe("falling back to a later model (ADR 0155)", () => {
  it("says which model failed and why, and that a paused model was skipped", async () => {
    const breaker = new Breaker();
    const routed = new RoutedProvider(
      [link("first", provider("mistral", 500)), link("second", provider("openai"))],
      breaker,
      quick,
    );
    const one = await routed.generateJson(req);
    expect(one.servedBy).toMatchObject({
      modelId: "second",
      fellBack: [{ modelId: "first", code: "http_500", error: expect.stringContaining("HTTP 500") }],
    });
    // The first is paused now: the next call goes to the second at once, and says so.
    const two = await routed.generateJson(req);
    expect(two.servedBy?.fellBack).toEqual([
      expect.objectContaining({ modelId: "first", code: "paused", error: "paused after an earlier failure" }),
    ]);
    // Without a failure, nothing is recorded.
    const fine = await new RoutedProvider([link("x", provider("mistral"))], new Breaker(), quick).generateJson(req);
    expect(fine.servedBy?.fellBack).toBeUndefined();
  });

  it("waits on a rate limit and asks the same model again before falling back (ADR 0156)", async () => {
    // Two 429s, then an answer: the first model serves, nothing falls back, nothing is paused.
    const breaker = new Breaker();
    const patient = new RoutedProvider(
      [link("first", provider("mistral", 429, 2)), link("second", provider("openai"))],
      breaker,
      quick,
    );
    const served = await patient.generateJson(req);
    expect(served.servedBy).toMatchObject({ modelId: "first" });
    expect(served.servedBy?.fellBack).toBeUndefined();
    expect(breaker.paused("first")).toBe(false);
    // Limited on every try: after the waits it falls back, and says why.
    const stuck = new RoutedProvider(
      [link("a", provider("mistral", 429)), link("b", provider("openai"))],
      new Breaker(),
      quick,
    );
    expect((await stuck.generateJson(req)).servedBy).toMatchObject({
      modelId: "b",
      fellBack: [{ modelId: "a", code: "rate_limited", error: expect.stringContaining("HTTP 429") }],
    });
  });

  it("hands a broken or cut-off JSON answer to the next model only where the caller asks for it, without pausing the model", async () => {
    const broken = {
      name: "openai",
      generateJson: async () => {
        throw new InvalidOutputError(
          "model output did not match the schema: the answer was cut off at the model's output limit",
        );
      },
    } as unknown as LlmProvider;
    // By default a wrong answer is final: another model wouldn't help a refusal or a bad prompt.
    await expect(
      new RoutedProvider([link("a", broken), link("b", provider("mistral"))], new Breaker(), quick).generateJson(req),
    ).rejects.toThrow(/cut off/);
    // A long design asks for it: the next model answers, and the record says why.
    const breaker = new Breaker();
    const served = await new RoutedProvider([link("a", broken), link("b", provider("mistral"))], breaker, quick, {
      invalidFallsBack: true,
    }).generateJson(req);
    expect(served.servedBy).toMatchObject({
      modelId: "b",
      fellBack: [{ modelId: "a", code: "invalid_output", error: expect.stringContaining("cut off") }],
    });
    expect(breaker.paused("a")).toBe(false);
  });

  it("names every model a failed call tried, and why", async () => {
    const cut = {
      name: "anthropic",
      generateJson: async () => {
        throw new InvalidOutputError(
          "model output did not match the schema: the answer was cut off at the model's output limit (64000 tokens, thinking included)",
        );
      },
    } as unknown as LlmProvider;
    const err = await new RoutedProvider([link("a", cut), link("b", provider("openai", 500))], new Breaker(), quick, {
      invalidFallsBack: true,
    })
      .generateJson(req)
      .catch((e: unknown) => e);
    expect(attemptsOf(err).map((a) => a.model)).toEqual(["a-model", "b-model"]);
    expect(failureText(err)).toMatch(
      /^every model of the task failed: a-model: model output .*cut off.* · b-model: HTTP 500/,
    );
    // One model alone: its name before its error.
    const one = await new RoutedProvider([link("a", cut)], new Breaker(), quick, { invalidFallsBack: true })
      .generateJson(req)
      .catch((e: unknown) => e);
    expect(failureText(one)).toMatch(/^a-model: model output did not match the schema: the answer was cut off/);
  });

  it("leaves out a model whose account ran out of credit, and waits for money when none has any", async () => {
    const broke = (name: string) =>
      ({
        name,
        generateJson: async () => {
          throw Object.assign(new Error("Your credit balance is too low to access the Anthropic API."), {
            status: 400,
          });
        },
      }) as unknown as LlmProvider;
    const breaker = new Breaker();
    const routed = new RoutedProvider([link("a", broke("anthropic")), link("b", provider("openai"))], breaker, quick);
    expect((await routed.generateJson(req)).servedBy).toMatchObject({
      modelId: "b",
      fellBack: [{ modelId: "a", code: "no_credit:credit_balance", error: expect.stringContaining("credit balance") }],
    });
    // Checked before the next call: the model out of credit isn't asked at all for half an hour.
    expect(breaker.noCredit("a")).toEqual({ until: expect.any(Date), cause: "credit_balance" });
    const next = await routed.generateJson(req);
    expect(next.servedBy?.fellBack).toEqual([
      // Skipped, it still names what paused it.
      expect.objectContaining({
        modelId: "a",
        code: "no_credit:credit_balance",
        error: expect.stringContaining("no credit left"),
      }),
    ]);
    // Every model out of credit: the call doesn't fail, it waits for a top-up.
    const none = new Breaker();
    const err = await new RoutedProvider(
      [link("x", broke("anthropic")), link("y", provider("openai", 402))],
      none,
      quick,
    )
      .generateJson(req)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ResourcesExhaustedError);
    expect((err as Error).message).toMatch(/^ai_resources: no model has credit left \(x-model: .*; y-model: HTTP 402/);
    // And the next call doesn't ask them again before the pause ends.
    await expect(
      new RoutedProvider([link("x", provider("anthropic")), link("y", provider("openai"))], none, quick).generateJson(
        req,
      ),
    ).rejects.toBeInstanceOf(ResourcesExhaustedError);
  });

  it("reads a JSON object with a sentence around it", () => {
    const schema = z.object({ ok: z.boolean() });
    expect(parseJsonReply('Here is the design:\n{"ok": true}\nHope this helps.', schema)).toEqual({
      ok: true,
      value: { ok: true },
    });
    expect(parseJsonReply('{"ok": tr', schema)).toEqual({ ok: false, problem: "the reply was not valid JSON" });
  });
});
