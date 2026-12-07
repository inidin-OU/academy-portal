// The knowledge evaluation tests' shared fixtures (ADR 0543): the sets that come with the harness, scripted
// models, a route's links, run dependencies and cases. knowledge-eval*.test.ts are one topic in two files.
import { join } from "node:path";
import type { ChainLink } from "../src/ai/connections.js";
import type { LlmProvider, TutorRequest, TutorResult } from "../src/ai/provider.js";
import { Breaker, RoutedProvider } from "../src/ai/routed.js";
import { NO_DETAILS, type RouteRecord } from "../src/eval/route.js";
import { type RunDeps } from "../src/eval/run.js";
import { loadSet, type AnswerEvalCase, type EvalSet } from "../src/eval/sets.js";

/** Where the harness's sets live. */
export const SETS = join(import.meta.dirname, "..", "eval");
/** The development and regression sets as the harness loads them. */
export const development = loadSet(join(SETS, "development.json"), "development");
export const regression = loadSet(join(SETS, "regression.json"), "regression");
/** The instant runs are stamped with. */
export const FIXED = new Date("2026-12-01T10:00:00Z");

/** A model that answers what the test says, with these citations and this stop reason. */
export function scripted(
  reply: (req: TutorRequest) => { text: string; citations?: number[]; stopReason?: string; inputTokens?: number },
): LlmProvider {
  return {
    name: "compatible",
    async streamTutor(req, onText, onCitation): Promise<TutorResult> {
      const r = reply(req);
      onText(r.text);
      for (const i of r.citations ?? []) onCitation({ searchResultIndex: i, citedText: "" });
      return {
        content: [{ type: "text", text: r.text }],
        text: r.text,
        citations: [],
        stopReason: r.stopReason ?? "stop",
        model: "scripted",
        usage: { inputTokens: r.inputTokens ?? 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
        run: { prompt: "p-test", schema: "c-test", params: { max_tokens: 4096 } },
      };
    },
    generateJson: () => Promise.reject(new Error("not used")),
    check: () => Promise.resolve(),
  };
}

export const link = (id: string, price: number | null = null): ChainLink => ({
  modelId: id,
  connectionId: `conn-${id}`,
  vendor: "compatible",
  apiKey: null,
  endpoint: "http://models.example.test/v1",
  model: id,
  inputPrice: price,
  outputPrice: price,
  cacheReadPrice: null,
  cacheWritePrice: null,
  voice: null,
  effort: null,
  overBudget: false,
});

export function routeOf(links: ChainLink[], contextLimit: number | null = null): RouteRecord {
  return {
    scope: "platform",
    requested: "chat.knowledge_answer",
    serving: "chat.knowledge_answer",
    links: links.map((l) => ({ ...l, host: "models.example.test", details: { ...NO_DETAILS, contextLimit } })),
    protection: false,
    refusal: null,
    paid: links.some((l) => (l.inputPrice ?? 0) > 0),
    unpriced: false,
  };
}

export function deps(provider: LlmProvider, links: ChainLink[], over: Partial<RunDeps> = {}): RunDeps {
  const routed = links.map((l) => ({ link: l, provider }));
  return {
    provider: routed.length ? new RoutedProvider(routed, new Breaker()) : null,
    links: routed,
    route: routeOf(links),
    versions: { code: null, parser: "r-test", retrieval: "q-test", embedding: null, corpus: "k-test" },
    capEur: null,
    timeoutMs: 5_000,
    now: () => FIXED,
    clock: () => 0,
    log: () => {},
    mascot: null,
    zone: "Europe/Paris",
    ingest: null,
    scratch: null,
    stages: null,
    ...over,
  };
}

export const answerCase = (over: Partial<AnswerEvalCase> = {}): AnswerEvalCase => ({
  id: "c1",
  class: "FACT-01",
  stage: "answer",
  language: "en",
  passages: [{ id: "p1", title: "Help desk", text: "The help desk is open from 08:00 to 18:00." }],
  question: "When is the help desk open?",
  history: [],
  conflicts: [],
  expect: {
    include: ["18:00"],
    includeAny: [],
    exclude: [],
    cites: ["p1"],
    calculated: [],
    calcGaps: [],
    figuresClean: false,
  },
  ...over,
});

export const set = (kind: EvalSet["kind"], cases: EvalSet["cases"], minimums: EvalSet["minimums"] = {}): EvalSet => ({
  kind,
  version: "t1",
  minimums,
  cases,
});
