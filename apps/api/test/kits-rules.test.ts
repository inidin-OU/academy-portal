import { describe, expect, it } from "vitest";
import { KitBlockBody, type KitTest } from "@academy/contracts";
import {
  bodyHash,
  graphProblem,
  moduleOrderGaps,
  projectGaps,
  uncovered,
  versionGaps,
  type StoredCheck,
} from "../src/kits/rules.js";

const body = (extra: Partial<Record<string, unknown>> = {}) =>
  KitBlockBody.parse({
    objectives: ["Variablen anlegen und ausgeben"],
    explanation: "Eine Variable beginnt mit $.",
    ...extra,
  });
const example = { key: "hello", title: "Hallo", files: { "index.php": "<?php echo 'Hallo';" }, expected: "Hallo" };
const check = (hash: string, passed = true, by: StoredCheck["by"] = null): StoredCheck => ({
  at: "2026-11-02T10:00:00Z",
  bodyHash: hash,
  by,
  passed,
  notes: "",
  results: [],
});
const anthropic = { provider: "anthropic", model: "claude-opus-5-5" };
const openai = { provider: "openai", model: "gpt-5" };

describe("the competency graph (ADR 0179)", () => {
  const c = (key: string, requires: string[] = []) => ({ key, requires });

  it("takes a graph without circles", () => {
    expect(graphProblem([c("syntax"), c("variables", ["syntax"]), c("functions", ["variables", "syntax"])])).toBeNull();
    expect(graphProblem([])).toBeNull();
  });

  it("names a key given twice, an unknown or own requirement, and a circle", () => {
    expect(graphProblem([c("a"), c("a")])).toMatch(/twice/);
    expect(graphProblem([c("a", ["b"])])).toMatch(/requires b, which is not/);
    expect(graphProblem([c("a", ["a"])])).toMatch(/requires itself/);
    expect(graphProblem([c("a", ["c"]), c("b", ["a"]), c("c", ["b"])])).toMatch(/circle: a → c → b → a/);
  });
});

describe("when a block version may be approved", () => {
  it("needs a review by another provider, made on the text as it is", () => {
    const b = body();
    const hash = bodyHash(b);
    const base = { body: b, bodyHash: hash, author: anthropic, basedOnStatus: null };
    // The copy check passed (ADR 0244), so only the review is at stake here.
    const originality = check(hash);
    expect(versionGaps({ ...base, checks: { originality } })).toEqual(["review_missing"]);
    expect(
      versionGaps({
        ...base,
        checks: { originality, review: check(hash, true, { provider: "Anthropic", model: "claude-sonnet-5-5" }) },
      }),
    ).toEqual(["review_same_provider"]);
    expect(versionGaps({ ...base, checks: { originality, review: check(hash, false, openai) } })).toEqual([
      "review_failed",
    ]);
    expect(versionGaps({ ...base, checks: { originality, review: check("older text", true, openai) } })).toEqual([
      "review_missing",
    ]);
    expect(versionGaps({ ...base, checks: { originality, review: check(hash, true, openai) } })).toEqual([]);
    // A person's text: any reviewer.
    expect(
      versionGaps({ ...base, author: null, checks: { originality, review: check(hash, true, anthropic) } }),
    ).toEqual([]);
  });

  it("needs the copy check passed on a base's text, not on a translation's (ADR 0244)", () => {
    const b = body();
    const hash = bodyHash(b);
    const review = check(hash, true, openai);
    const base = { body: b, bodyHash: hash, author: anthropic, basedOnStatus: null };
    expect(versionGaps({ ...base, checks: { review } })).toEqual(["copy_unchecked"]);
    expect(versionGaps({ ...base, checks: { review, originality: check(hash, false) } })).toEqual(["copy_found"]);
    expect(versionGaps({ ...base, checks: { review, originality: check("older text") } })).toEqual(["copy_unchecked"]);
    expect(versionGaps({ ...base, basedOnStatus: "approved", checks: { review } })).toEqual([]);
  });

  it("needs examples run, claims proven by the claims check and security claims checked on their own", () => {
    const b = body({
      examples: [example],
      claims: [
        {
          key: "hash",
          sentence: "password_hash() nutzt standardmäßig bcrypt.",
          kind: "security",
          sourceUrl: "https://www.php.net/manual/de/function.password-hash.php",
        },
        { key: "match", sentence: "match gibt es ab PHP 8.0.", kind: "version" },
      ],
    });
    const hash = bodyHash(b);
    const review = check(hash, true, openai);
    const base = { body: b, bodyHash: hash, author: anthropic, basedOnStatus: null };
    const originality = check(hash);
    expect(versionGaps({ ...base, checks: { review, originality } })).toEqual([
      "examples_not_run",
      "claims_unproven",
      "security_unchecked",
    ]);
    expect(versionGaps({ ...base, checks: { review, originality, execution: check(hash, false) } })).toContain(
      "examples_failed",
    );
    // The claims check proves each claim, by a source or (no usable source) a consensus: its result decides.
    const all = { review, originality, execution: check(hash), claims: check(hash), security: check(hash) };
    expect(versionGaps({ ...base, checks: all })).toEqual([]);
    expect(versionGaps({ ...base, checks: { ...all, claims: check(hash, false) } })).toEqual(["claims_unproven"]);
  });

  it("needs a variant's base approved first", () => {
    const b = body();
    const hash = bodyHash(b);
    const checks = { review: check(hash, true, openai) };
    expect(versionGaps({ body: b, bodyHash: hash, author: anthropic, checks, basedOnStatus: "draft" })).toEqual([
      "based_on_not_approved",
    ]);
    expect(versionGaps({ body: b, bodyHash: hash, author: anthropic, checks, basedOnStatus: "approved" })).toEqual([]);
  });

  it("binds checks to the text: the same text gives the same hash, another text another", () => {
    expect(bodyHash(body())).toBe(bodyHash(body()));
    expect(bodyHash(body({ explanation: "Anders." }))).not.toBe(bodyHash(body()));
  });
});

describe("module templates and compositions", () => {
  const requires = new Map([
    ["syntax", []],
    ["variables", ["syntax"]],
    ["arrays", ["variables"]],
    ["pdo", ["arrays", "functions"]],
    ["functions", ["variables"]],
  ]);

  it("finds blocks placed before what they need", () => {
    const blocks = [
      { key: "basics", teaches: ["syntax", "variables"] },
      { key: "db", teaches: ["pdo"] },
      { key: "lists", teaches: ["arrays"] },
    ];
    expect(moduleOrderGaps(blocks, requires, new Set())).toEqual([{ block: "db", missing: ["arrays", "functions"] }]);
    // An earlier module taught functions and arrays.
    expect(moduleOrderGaps(blocks, requires, new Set(["functions", "arrays"]))).toEqual([]);
  });

  it("asks a project's tests from another provider than its code, for every milestone", () => {
    const t: KitTest = { key: "list", title: "Liste", expect: { contains: ["Rezepte"], excludes: [] } };
    expect(projectGaps([{ tests: [t] }, { tests: [] }], { code: anthropic, tests: openai })).toEqual([
      "milestone_without_tests",
    ]);
    expect(projectGaps([{ tests: [t] }], { code: anthropic })).toEqual(["tests_author_unknown"]);
    expect(projectGaps([{ tests: [t] }], { code: anthropic, tests: { provider: "anthropic", model: "x" } })).toEqual([
      "tests_same_provider",
    ]);
    expect(projectGaps([{ tests: [t] }], { code: anthropic, tests: openai })).toEqual([]);
  });

  it("lists the mandatory competencies nothing covers, in the graph's order", () => {
    expect(uncovered(["syntax", "variables", "pdo"], new Set(["variables"]))).toEqual(["syntax", "pdo"]);
  });
});
