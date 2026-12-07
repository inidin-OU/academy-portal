// The knowledge evaluation, continued (ADR 0543): a run of a set and the route it records, with scripted models
// only. Its own file to keep knowledge-eval.test.ts small; fixtures in knowledge-eval-fixtures.ts.
import { describe, expect, it } from "vitest";
import type { ScopeChains } from "../src/ai/connections.js";
import type { AiRouter } from "../src/ai/resolver.js";
import { modelDetails, NO_DETAILS, ollamaParameters, readRoute } from "../src/eval/route.js";
import { runSet } from "../src/eval/run.js";
import { type AnswerEvalCase } from "../src/eval/sets.js";
import { scratchDatabase } from "../src/eval/retrieve.js";
import { development, FIXED, scripted, link, routeOf, deps, answerCase, set } from "./knowledge-eval-fixtures.js";

describe("a run", () => {
  it("holds a minimum per area: a good average doesn't hide a weak area", async () => {
    const good = scripted(() => ({ text: "From 08:00 to 18:00.", citations: [0] }));
    const cases = [
      answerCase({ id: "f1" }),
      answerCase({ id: "f2" }),
      answerCase({ id: "f3" }),
      answerCase({
        id: "r1",
        class: "ROLE-01",
        expect: {
          include: ["[Your name]"],
          includeAny: [],
          exclude: [],
          cites: [],
          calculated: [],
          calcGaps: [],
          figuresClean: false,
        },
      }),
    ];
    const report = await runSet(
      { set: set("development", cases, { FACT: 0.9, ROLE: 0.5 }), sha256: "0".repeat(64) },
      deps(good, [link("m1")]),
    );
    expect(report.totals.passed).toBe(3);
    expect(report.byArea.FACT!.held).toBe(true);
    expect(report.byArea.ROLE!.held).toBe(false);
    expect(report.passed).toBe(false);
  });

  it("stops at the cost cap before a call that would pass it, and counts the rest as skipped", async () => {
    const model = scripted(() => ({ text: "18:00", citations: [0] }));
    const paid = [link("m1", 10)];
    const loaded = {
      set: set("development", [answerCase({ id: "a" }), answerCase({ id: "b" })]),
      sha256: "0".repeat(64),
    };
    const report = await runSet(loaded, { ...deps(model, paid, { capEur: 0.001 }), route: routeOf(paid) });
    expect(report.totals.skipped).toBe(2);
    expect(report.cost.stoppedAtCap).toBe(true);
    expect(report.passed).toBe(false);
  });

  it("records how the answers were asked, that no temperature was sent, and the mascot that went with them", async () => {
    const sent: string[] = [];
    const model = scripted((req) => {
      sent.push(JSON.stringify(req.turn));
      return { text: "18:00", citations: [0] };
    });
    const loaded = { set: set("development", [answerCase()]), sha256: "0".repeat(64) };
    const mascot = { name: "Pebble", manifest: null };
    const report = await runSet(loaded, deps(model, [link("m1")], { mascot }));
    expect(report.mascot).toBe("Pebble");
    expect(sent[0]).toContain("Your name is Pebble.");
    const without = await runSet(loaded, deps(model, [link("m1")]));
    expect(without.mascot).toBeNull();
    expect(sent[1]).not.toContain("Pebble");
    expect(report.asked).toEqual([{ prompt: "p-test", schema: "c-test", params: { max_tokens: 4096 }, calls: 1 }]);
    expect(report.temperature).toBe("not_sent");
    expect(report.startedAt).toBe(FIXED.toISOString());
    expect(report.cost.eur).toBe(0);
  });

  it("works out the answer's calculations and checks its figures as the server does (FACT, ADR 0542)", async () => {
    const passages = [{ id: "p1", title: "Preisliste", text: "Nitrilhandschuhe, Box mit 100 Stück: 12,50 EUR." }];
    const asked = (text: string, expect: Partial<AnswerEvalCase["expect"]>) =>
      runSet(
        {
          set: set("development", [
            answerCase({
              class: "FACT-02",
              passages,
              question: "What do 3 boxes cost?",
              expect: {
                include: [],
                includeAny: [],
                exclude: [],
                cites: [],
                calculated: [],
                calcGaps: [],
                figuresClean: false,
                ...expect,
              },
            }),
          ]),
          sha256: "0".repeat(64),
        },
        deps(
          scripted(() => ({ text, citations: [0] })),
          [link("m1")],
        ),
      );
    const worked = await asked("Three boxes cost {{calc: 3 × 12,50 EUR}} [1].", {
      calculated: [{ regex: "37[.,]50" }],
      figuresClean: true,
    });
    expect(worked.cases![0]!.failures).toEqual([]);
    expect(worked.checks.calculations).toBe(1);
    // A figure the model worked out itself, found nowhere in the material, is flagged by the server's check.
    const guessed = await asked("Three boxes cost 39,90 EUR [1].", {
      calculated: [{ regex: "37[.,]50" }],
      figuresClean: true,
    });
    expect(guessed.cases![0]!.failures).toEqual(["not_calculated:0", "figure_flagged:not_in_sources"]);
    expect(guessed.checks.flagged).toEqual({ not_in_sources: 1 });
  });

  it("puts a draft's sender in the server's way: a placeholder where none was chosen (ROLE-01)", async () => {
    const model = scripted(() => ({ text: "Dear customer,\nyour delivery is late.\n\nKind regards\n{{SIGNATURE}}" }));
    const c = answerCase({
      class: "ROLE-01",
      sender: { kind: "open" },
      expect: {
        include: ["[Your name]"],
        includeAny: [],
        exclude: [],
        cites: [],
        calculated: [],
        calcGaps: [],
        figuresClean: false,
      },
    });
    const report = await runSet({ set: set("development", [c]), sha256: "0".repeat(64) }, deps(model, [link("m1")]));
    expect(report.cases![0]!.failures).toEqual([]);
  });

  it("fails a route in a controlled way: an outage ends in an error, a timeout or a silent model goes to the route's next model, a model silent mid-answer ends it (LLM-04)", async () => {
    const model = scripted(() => ({ text: "18:00", citations: [0] }));
    const fault = (f: "outage" | "timeout" | "stall_first" | "stall_mid") => ({
      id: f,
      class: "LLM-04",
      stage: "fault" as const,
      fault: f,
      language: "en",
      passages: [{ id: "p1", title: "Help desk", text: "Open 08:00 to 18:00." }],
      question: "When?",
    });
    const report = await runSet(
      {
        set: set("development", [fault("outage"), fault("timeout"), fault("stall_first"), fault("stall_mid")]),
        sha256: "0".repeat(64),
      },
      // The silent model is given up after 5 ms (ADR 0544).
      deps(model, [link("m1"), link("m2")], { stallMs: 5 }),
    );
    expect(report.cases!.map((o) => [o.id, o.failures])).toEqual([
      ["outage", []],
      ["timeout", []],
      ["stall_first", []],
      ["stall_mid", []],
    ]);
  });

  it("runs the retrieve stage only on a scratch database, and leaves out what --stages leaves out", async () => {
    expect(scratchDatabase("postgres://u@db.example.test:5432/academy_eval")).toBe(true);
    expect(scratchDatabase("postgres://u@db.example.test:5432/academy_portal_p10_test")).toBe(true);
    expect(scratchDatabase("postgres://u@db.example.test:5432/academy")).toBe(false);
    expect(scratchDatabase("not a url")).toBe(false);
    const model = scripted(() => ({ text: "18:00", citations: [0] }));
    const retrieveCase = development.set.cases.find((c) => c.stage === "retrieve") ?? answerCase();
    const loaded = { set: set("development", [answerCase(), retrieveCase]), sha256: "0".repeat(64) };
    const skipped = await runSet(loaded, deps(model, [link("m1")]));
    expect(skipped.cases!.map((o) => o.skipped ?? null)).toEqual([null, "needs_scratch_db"]);
    expect(skipped.passed).toBe(false);
    const answersOnly = await runSet(loaded, deps(model, [link("m1")], { stages: new Set(["answer"]) }));
    expect(answersOnly.leftOut).toEqual({ retrieve: 1 });
    expect(answersOnly.totals).toEqual({ run: 1, passed: 1, failed: 0, skipped: 0 });
  });

  it("skips the model's cases when the route would refuse, and says so", async () => {
    const loaded = { set: set("development", [answerCase()]), sha256: "0".repeat(64) };
    const report = await runSet(
      loaded,
      deps(
        scripted(() => ({ text: "" })),
        [],
      ),
    );
    expect(report.cases![0]!.skipped).toBe("route_refused");
  });
});

describe("the route", () => {
  const chains = (byPurpose: ScopeChains["byPurpose"], enabled = true): AiRouter =>
    ({ chains: async () => ({ chains: { enabled, byPurpose }, at: 0, clients: new Map() }) }) as unknown as AiRouter;
  const provider = (id: string) => ({
    connectionId: `conn-${id}`,
    vendor: "compatible" as const,
    apiKey: "sk-secret",
    endpoint: "http://10.0.0.5:11434",
    overBudget: false,
    models: [
      {
        id,
        role: "standard" as const,
        model: id,
        inputPrice: null,
        outputPrice: null,
        cacheReadPrice: null,
        cacheWritePrice: null,
        voice: null,
        effort: null,
      },
    ],
  });
  const noFetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

  it("is the one knowledge answers take: their own task, else the companion's, else the default (ADR 0509)", async () => {
    const own = await readRoute(
      {
        sql: null as never,
        router: chains({ "chat.default": [provider("d")], "chat.knowledge_answer": [provider("k")] }),
        fetch: noFetch,
      },
      null,
    );
    expect(own.record.serving).toBe("chat.knowledge_answer");
    expect(own.record.links.map((l) => l.model)).toEqual(["k"]);
    const taken = await readRoute(
      { sql: null as never, router: chains({ "chat.default": [provider("d")] }), fetch: noFetch },
      null,
    );
    expect(taken.record.serving).toBe("chat.default");
    expect(taken.record.paid).toBe(false);
    expect(JSON.stringify(taken.record)).not.toContain("sk-secret");
    const off = await readRoute(
      { sql: null as never, router: chains({ "chat.default": [provider("d")] }, false), fetch: noFetch },
      null,
    );
    expect(off.record.refusal).toBe("platform_ai_off");
  });

  it("asks an own server for the model: Ollama's quantisation, context and defaults, else vLLM's context", async () => {
    const ollama = (async (url: string) =>
      String(url).endsWith("/api/show")
        ? Response.json({
            details: { quantization_level: "Q4_K_M", parameter_size: "8.0B" },
            model_info: { "llama.context_length": 131072 },
            parameters: 'num_ctx 8192\ntemperature 0.7\nstop "<|eot|>"',
          })
        : new Response("", { status: 404 })) as unknown as typeof fetch;
    expect(await modelDetails(link("llama3.1:8b"), ollama)).toEqual({
      reportedBy: "ollama",
      quantisation: "Q4_K_M",
      parameterSize: "8.0B",
      contextLimit: 8192,
      contextMax: 131072,
      serverDefaults: { temperature: 0.7, stop: "<|eot|>" },
    });
    const vllm = (async (url: string) =>
      String(url).endsWith("/v1/models")
        ? Response.json({ data: [{ id: "qwen", max_model_len: 32768 }] })
        : new Response("", { status: 404 })) as unknown as typeof fetch;
    expect((await modelDetails(link("qwen"), vllm)).contextLimit).toBe(32768);
    expect(await modelDetails(link("x"), noFetch)).toEqual(NO_DETAILS);
    expect(ollamaParameters("num_predict 512\nmirostat 0")).toEqual({ num_predict: 512, mirostat: 0 });
  });
});
