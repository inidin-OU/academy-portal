import { describe, expect, it } from "vitest";
import { KitChecklist } from "@academy/contracts";
import {
  byRounds,
  carries,
  claimUnit,
  CODE,
  copyUnit,
  countRounds,
  dueOpinions,
  keptNotes,
  limitRepair,
  repairLimit,
  runUnit,
  unitsNamed,
  withOpinions,
} from "../src/kits/repair-rounds.js";
import type { Sql } from "../src/db/client.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { estimateIssues, reachableVoters } from "../src/kits/preflight.js";
import type { UnitResult } from "../src/kits/unit-review.js";
import type { WriterBody } from "../src/kits/writer-body.js";

/** Repairs limited by the code, three rounds per unit (ADR 0505 part 4). */

const list = KitChecklist.parse({
  units: [
    { key: "intro", kind: "section", title: "Einleitung", task: "t", criteria: ["c"] },
    { key: "hello", kind: "example", title: "Hallo", task: "t", criteria: ["c"] },
    { key: "sum", kind: "exercise", title: "Summe", task: "t", criteria: ["c"], dependsOn: ["hello"] },
    { key: "q1", kind: "question", title: "Frage", task: "t", criteria: ["c"] },
  ],
});

const block = (over: Partial<WriterBody> = {}): WriterBody => ({
  objectives: ["Ausgeben"],
  sections: [{ key: "intro", title: "Einleitung", text: "Text." }],
  examples: [{ key: "hello", title: "Hallo", files: [{ name: "a.cbl", content: "DISPLAY 'A'." }] }],
  exercises: [
    { key: "sum", title: "Summe", task: "Rechne.", starter: [], solution: [], tests: [] },
    { key: "other", title: "Andere", task: "Tu was.", starter: [], solution: [], tests: [] },
  ],
  mistakes: [{ title: "Punkt", symptom: "s", fix: "f" }],
  questions: [{ key: "q1", kind: "choice", prompt: "?", options: ["a", "b"], correct: [0], why: "w" }],
  flashcards: [],
  claims: [
    { key: "c1", sentence: "cobc übersetzt.", kind: "default", unit: "intro" },
    { key: "c2", sentence: "Frage.", kind: "default", unit: "q1" },
  ],
  sources: [],
  ...over,
});

describe("findings belong to units", () => {
  it("tells the unit of a run, a copy finding, a claim and a text", () => {
    expect(runUnit("exercise:sum:t1")).toBe("sum");
    expect(runUnit("example:hello")).toBe("hello");
    expect(copyUnit("exercise:sum")).toBe("sum");
    expect(copyUnit("explanation")).toBe("sections");
    expect(copyUnit("mistakes")).toBe("mistakes");
    expect(claimUnit({ key: "c1", unit: "intro" })).toBe("intro");
    expect(claimUnit({ key: "c9" })).toBe("claim:c9");
    expect(unitsNamed("example hello: the output differs from sum", list)).toEqual(["hello", "sum"]);
    expect(unitsNamed("hello-world is not hello_x", list)).toEqual([]);
  });
});

describe("three rounds per unit", () => {
  it("gives a unit two repairs after its draft; a new finding or another check doesn't reset the count", () => {
    let used = {};
    const findings = [
      { unit: "hello", text: "review: wrong output" },
      { unit: "sum", text: "run: test fails" },
    ];
    expect(byRounds(findings, used).repair).toHaveLength(2);
    used = countRounds(used, ["hello", "sum", "hello"]);
    expect(used).toEqual({ hello: 1, sum: 1 });
    used = countRounds(used, ["hello"]);
    // hello has had its draft and two corrections: a claims finding on it now goes to a decision.
    const next = byRounds([{ unit: "hello", text: "claims: contradicted" }, ...findings.slice(1)], used);
    expect(next.spent.map((f) => f.unit)).toEqual(["hello"]);
    expect(next.repair.map((f) => f.unit)).toEqual(["sum"]);
  });
});

describe("the code holds a repair to its findings", () => {
  it("takes the units of the findings and the units that use them; keeps everything else as it was", () => {
    const limit = repairLimit([{ unit: "hello", text: "example hello: wrong output" }], list);
    expect([...limit.units].sort()).toEqual(["hello", "sum"]);
    const before = block();
    const after = block({
      examples: [{ key: "hello", title: "Hallo", files: [{ name: "a.cbl", content: "DISPLAY 'B'." }] }],
      exercises: [
        { key: "sum", title: "Summe", task: "Rechne mit B.", starter: [], solution: [], tests: [] },
        { key: "other", title: "Andere", task: "Ganz anders.", starter: [], solution: [], tests: [] },
      ],
      sections: [{ key: "intro", title: "Einleitung", text: "Neu geschrieben." }],
      mistakes: [],
    });
    const { body, refused } = limitRepair(before, after, limit);
    expect(body.examples[0]!.files[0]!.content).toBe("DISPLAY 'B'.");
    expect(body.exercises.map((x) => x.task)).toEqual(["Rechne mit B.", "Tu was."]);
    expect(body.sections[0]!.text).toBe("Text.");
    expect(body.mistakes).toEqual(before.mistakes);
    expect(refused.sort()).toEqual(["exercises other", "mistakes", "sections intro"]);
  });

  it("keeps a unit the repair dropped, refuses a new one, and lets a claim of an allowed unit change", () => {
    const limit = repairLimit([{ unit: "intro", text: "section intro: wrong" }], list);
    const after = block({
      sections: [
        { key: "intro", title: "Einleitung", text: "Richtig." },
        { key: "extra", title: "Mehr", text: "Neu." },
      ],
      questions: [],
      claims: [
        { key: "c1", sentence: "cobc übersetzt COBOL.", kind: "default", unit: "intro" },
        { key: "c2", sentence: "Anders.", kind: "default", unit: "q1" },
      ],
    });
    const { body, refused } = limitRepair(block(), after, limit);
    expect(body.sections.map((x) => x.key)).toEqual(["intro"]);
    expect(body.questions.map((x) => x.key)).toEqual(["q1"]);
    expect(body.claims.map((c) => c.sentence)).toEqual(["cobc übersetzt COBOL.", "Frage."]);
    expect(refused.sort()).toEqual(["claims c2", "questions q1 (dropped)", "sections extra (new)"]);
  });

  it("lets a missing unit be written, a whole finding add units, and a code finding without a unit touch the code", () => {
    const missing = repairLimit([{ unit: "q2", text: "question q2: missing" }], list);
    const added = block({ questions: [...block().questions, { ...block().questions[0]!, key: "q2" }] });
    expect(limitRepair(block(), added, missing).refused).toEqual([]);
    const whole = repairLimit([{ unit: "_whole", text: "the block misses a step between hello and sum" }], list);
    expect(whole.added).toBe(true);
    expect([...whole.units].sort()).toEqual(["hello", "sum"]);
    expect(whole.parts.has("objectives")).toBe(true);
    const code = repairLimit([{ unit: CODE, text: "SQL built from input" }], list);
    expect([...code.parts].sort()).toEqual(["examples", "exercises"]);
  });
});

describe("checks a repair left alone", () => {
  const edits = [
    { from: "h0", parts: ["sections" as const] },
    { from: "h1", parts: ["examples" as const] },
  ];

  it("carries a passed check made before repairs that changed none of its parts", () => {
    expect(carries({ passed: true, bodyHash: "h0" }, edits, ["claims"])).toBe(true);
    expect(carries({ passed: true, bodyHash: "h0" }, edits, ["examples", "exercises"])).toBe(false);
    expect(carries({ passed: true, bodyHash: "h1" }, edits, ["sections"])).toBe(true);
    expect(carries({ passed: false, bodyHash: "h0" }, edits, ["claims"])).toBe(false);
    expect(carries({ passed: true, bodyHash: "other" }, edits, ["claims"])).toBe(false);
    expect(keptNotes(["claims"], keptNotes(["claims"], "3 of 3 proven"))).toBe(
      "Kept: claims unchanged since it was made. 3 of 3 proven",
    );
  });
});

describe("the decision after three rounds", () => {
  const result = (unitKey: string, status: UnitResult["status"], fingerprint = `f-${unitKey}`): UnitResult => ({
    unitKey,
    status,
    problem: "p",
    reason: "r",
    fix: "x",
    criterion: "c",
    fingerprint,
    round: 3,
  });
  const prints = new Map([
    ["hello", "f-hello"],
    ["sum", "f-sum"],
  ]);

  it("asks a second opinion only for failed units that used their rounds, once per text", () => {
    const latest = new Map([
      ["hello", result("hello", "failed")],
      ["sum", result("sum", "failed")],
    ]);
    const used = { hello: 2, sum: 1 };
    expect(dueOpinions(latest, new Map(), prints, used)).toEqual(["hello"]);
    expect(dueOpinions(latest, new Map([["hello", result("hello", "failed")]]), prints, used)).toEqual([]);
    expect(dueOpinions(latest, new Map([["hello", result("hello", "failed", "old")]]), prints, used)).toEqual([
      "hello",
    ]);
  });

  it("counts a finding a second opinion found not to hold as passed, on the same text only", () => {
    const latest = new Map([
      ["hello", result("hello", "failed")],
      ["sum", result("sum", "failed")],
    ]);
    withOpinions(
      latest,
      new Map([
        ["hello", result("hello", "passed")],
        ["sum", result("sum", "passed", "old")],
      ]),
      prints,
    );
    expect(latest.get("hello")?.status).toBe("passed");
    expect(latest.get("hello")?.problem).toMatch(/does not hold, second opinion/);
    expect(latest.get("sum")?.status).toBe("failed");
  });
});

describe("what would hold a run up, told before it starts", () => {
  /** A picker with the providers set for "third review": each pick leaves out the ones to avoid. */
  const picker =
    (third: string[]): KitModelPicker =>
    (task, avoid) => {
      const provider = (task === "consensus" ? third : ["anthropic"]).find((p) => !avoid.includes(p));
      return provider
        ? Promise.resolve({ provider, model: `${provider}-model` } as never)
        : Promise.reject(new Error("none left"));
    };
  // No setting stored: the default quorum, 2 of 2.
  const sql = (() => Promise.resolve([])) as unknown as Sql;

  it("counts the voters a statement without a source can have, never the writer's provider", async () => {
    expect(await reachableVoters(picker(["anthropic", "openai", "mistral"]), null, "anthropic", 4)).toBe(2);
    expect(await reachableVoters(picker(["anthropic", "openai"]), null, "anthropic", 2)).toBe(1);
  });

  it("names a task without a model, a model without a price and a quorum that can't be reached", async () => {
    const parts = [
      { task: "write" as const, calls: 1, eur: 0.2, provider: "anthropic", model: "a", effort: "medium" as const },
      { task: "review" as const, calls: 2, eur: null, provider: "openai", model: "o", effort: "high" as const },
    ];
    const unset = [{ task: "security" as const, message: "no provider with a model for it" }];
    expect(
      await estimateIssues(sql, picker(["anthropic", "openai"]), { tenantId: null, writer: "anthropic" }, parts, unset),
    ).toEqual([
      { kind: "task_unconfigured", task: "security", message: "no provider with a model for it" },
      { kind: "price_missing", task: "review", provider: "openai", model: "o" },
      { kind: "quorum_unreachable", voters: 2, agree: 2, available: 1 },
    ]);
    expect(
      await estimateIssues(sql, picker(["openai", "mistral"]), { tenantId: null, writer: "anthropic" }, [], []),
    ).toEqual([]);
  });
});
