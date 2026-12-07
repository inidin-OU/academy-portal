import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildReport, renderReport, searchLine } from "../src/eval/report.js";
import { runRetrieve, type ScratchDeps } from "../src/eval/retrieve.js";
import { loadSet, type EvalSet, type RetrieveEvalCase } from "../src/eval/sets.js";
import {
  buildFixture,
  describeTexts,
  fixtureBytes,
  FixtureError,
  fixturePath,
  NOT_RUN,
  planSearch,
  retrieveCases,
  retrieveTexts,
  type SearchState,
  type VectorSearch,
} from "../src/eval/vectors.js";
import { createTestApp, type TestContext } from "./helpers.js";

/** Vector search in the evaluation from a fixture made once (ADR 0561). No provider is called here. */

const SETS = join(import.meta.dirname, "..", "eval");
const development = loadSet(join(SETS, "development.json"), "development");
const regression = loadSet(join(SETS, "regression.json"), "regression");
const allRetrieve = [development, regression].flatMap((l) => retrieveCases(l.set, null));
const CREATED = "2026-12-03T12:00:00.000Z";
const MODEL = "text-embedding-3-small";

/** A stand-in vector of a text: the same text, the same vector. */
const fakeVector = (text: string, dims = 8) =>
  [...createHash("sha256").update(text).digest()].slice(0, dims).map((b) => b / 127.5 - 1);

const fixtureOf = (cases: readonly RetrieveEvalCase[], model = MODEL) =>
  buildFixture({
    set: "development",
    texts: retrieveTexts(cases),
    vendor: "openai",
    model,
    parser: "r-test",
    createdAt: CREATED,
    embed: async (texts) => texts.map((t) => fakeVector(t)),
  });

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "eval-vectors-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function written(cases: readonly RetrieveEvalCase[], name: string, model = MODEL) {
  const file = join(dir, name, `development.${model}.json.gz`);
  rmSync(join(dir, name), { recursive: true, force: true });
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(file, fixtureBytes(await fixtureOf(cases, model)));
  return file;
}

describe("planning the search of a run", () => {
  const cases = retrieveCases(development.set, null);

  it("searches hybrid with a fixture of the route's model that has every text, and names model and date", async () => {
    const file = await written(cases, "fresh");
    const { state, vectors } = planSearch({ cases, routeModel: MODEL, file, pgvector: true });
    expect(state).toMatchObject({ mode: "hybrid", reason: null, degraded: false });
    expect(state.fixture).toMatchObject({ model: MODEL, dims: 8, createdAt: CREATED, vendor: "openai" });
    expect(vectors?.model).toBe(MODEL);
  });

  it("falls back to full text, never silently, and says why", async () => {
    const file = await written(cases, "reasons");
    const plan = (over: Partial<Parameters<typeof planSearch>[0]>) =>
      planSearch({ cases, routeModel: MODEL, file, pgvector: true, ...over }).state;
    // An organisation without an embeddings model searches full text in production too: measured as such.
    expect(plan({ routeModel: null })).toMatchObject({
      mode: "full_text",
      reason: "no_embeddings_route",
      degraded: false,
    });
    expect(plan({ file: join(dir, "nowhere", "development.x.json.gz") })).toMatchObject({
      reason: "fixture_missing",
      degraded: true,
    });
    // The route's model has no fixture, another model has one.
    expect(
      plan({ routeModel: "mistral-embed", file: join(dir, "reasons", "development.mistral-embed.json.gz") }),
    ).toMatchObject({ reason: "model_differs", degraded: true });
    const other = await written(cases, "other-model", "mistral-embed");
    expect(plan({ file: other })).toMatchObject({ reason: "model_differs", degraded: true });
    const broken = join(dir, "reasons", "broken.json.gz");
    writeFileSync(broken, "not gzip");
    expect(plan({ file: broken })).toMatchObject({ reason: "fixture_invalid", degraded: true });
    // A question changed after the fixture was made.
    const changed = cases.map((c, i) => (i === 0 ? { ...c, query: `${c.query} (changed)` } : c));
    expect(plan({ cases: changed })).toMatchObject({ reason: "texts_changed", degraded: true });
    // A document changed.
    const edited = cases.map((c, i) =>
      i === 0
        ? { ...c, documents: c.documents.map((d) => ({ ...d, markdown: `${d.markdown}\n\nOne more line.` })) }
        : c,
    );
    expect(plan({ cases: edited })).toMatchObject({ reason: "texts_changed", degraded: true });
    expect(plan({ pgvector: false })).toMatchObject({ reason: "no_pgvector", degraded: true });
    expect(plan({ cases: [] }).mode).toBe("not_run");
  });

  it("leaves the search out when --stages leaves the retrieve stage out", () => {
    expect(retrieveCases(development.set, new Set(["answer"]))).toEqual([]);
    expect(retrieveCases(development.set, null).length).toBeGreaterThan(0);
  });

  it("comes with fixtures that fit the sets of the repository (rerun the one-time script after changing a retrieve case)", () => {
    for (const loaded of [development, regression]) {
      const { state } = planSearch({
        cases: retrieveCases(loaded.set, null),
        routeModel: "default",
        file: fixturePath(loaded.set.kind, MODEL),
        pgvector: true,
      });
      expect([loaded.set.kind, state.mode, state.reason]).toEqual([loaded.set.kind, "hybrid", null]);
    }
  });
});

describe("making a fixture", () => {
  it("keeps one vector per text, all of one size, and refuses an answer short of one", async () => {
    const f = await fixtureOf(allRetrieve);
    const texts = retrieveTexts(allRetrieve);
    expect(Object.keys(f.passages)).toHaveLength(texts.passages.length);
    expect(Object.keys(f.queries)).toHaveLength(texts.queries.length);
    expect(f).toMatchObject({
      format: 1,
      dims: 8,
      encoding: "float32-le-base64",
      inputs: { passageChars: 4000, queryChars: 2000 },
    });
    const short = buildFixture({
      set: "x",
      texts,
      vendor: "openai",
      model: MODEL,
      parser: null,
      createdAt: CREATED,
      embed: async (t) => t.slice(1).map((x) => fakeVector(x)),
    });
    await expect(short).rejects.toMatchObject({ code: "vectors_missing" });
    const uneven = buildFixture({
      set: "x",
      texts,
      vendor: "openai",
      model: MODEL,
      parser: null,
      createdAt: CREATED,
      embed: async (t) => t.map((x, i) => fakeVector(x, i ? 8 : 4)),
    });
    await expect(uneven).rejects.toBeInstanceOf(FixtureError);
  });

  it("shows what it would send, of a holdout set only counts", () => {
    const cases = retrieveCases(development.set, null);
    const texts = retrieveTexts(cases);
    const shown = describeTexts("development", cases, texts, false).join("\n");
    expect(shown).toContain(cases[0]!.query);
    const holdout = describeTexts("holdout", cases, texts, true);
    expect(holdout).toHaveLength(1);
    for (const c of cases) {
      expect(holdout[0]).not.toContain(c.query);
      for (const d of c.documents) expect(holdout[0]).not.toContain(d.title);
    }
  });
});

describe("the report", () => {
  const facts = (search: SearchState) => ({
    set: { kind: "development", version: "t1", minimums: {}, cases: [] } as EvalSet,
    sha256: "0".repeat(64),
    startedAt: CREATED,
    route: null,
    versions: { code: null, parser: "r-test", retrieval: "q-test", embedding: null, corpus: "k-test" },
    asked: [],
    temperatureSent: false,
    mascot: null,
    search,
    leftOut: {},
    capEur: null,
    stoppedAtCap: false,
  });
  const fixture = {
    file: "f",
    vendor: "openai",
    model: MODEL,
    dims: 1536,
    createdAt: CREATED,
    textsSha256: "a".repeat(64),
  };

  it("names the kind of search, the model and the fixture's date; full text where production uses vectors does not pass", () => {
    const hybrid = buildReport(
      facts({ mode: "hybrid", reason: null, degraded: false, routeModel: MODEL, fixture }),
      [],
    );
    expect(hybrid.passed).toBe(true);
    expect(hybrid.search).toMatchObject({ mode: "hybrid", drift: 0, fixture: { model: MODEL, createdAt: CREATED } });
    expect(renderReport(hybrid)).toContain(searchLine(hybrid.search));
    expect(searchLine(hybrid.search)).toContain("2026-12-03");

    const stale = buildReport(
      facts({ mode: "full_text", reason: "texts_changed", degraded: true, routeModel: MODEL, fixture }),
      [],
    );
    expect(stale.passed).toBe(false);
    expect(stale.search).toMatchObject({ mode: "full_text", reason: "texts_changed" });
    // own words: the harness's own message, the one the person is told to act on
    expect(searchLine(stale.search)).toContain("Einmal-Skript neu laufen lassen");

    const none = buildReport(
      facts({ mode: "full_text", reason: "no_embeddings_route", degraded: false, routeModel: null, fixture: null }),
      [],
    );
    expect(none.passed).toBe(true);
    expect(buildReport(facts(NOT_RUN), []).search.mode).toBe("not_run");
  });
});

describe("the retrieve stage with the fixture's vectors", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
    // The test image has pgvector, as production: without it these cases would search full text only.
    const [row] = await ctx.services.sql<{ ok: boolean }[]>`select knowledge_vectors_setup() as ok`;
    if (row?.ok !== true) throw Object.assign(new Error("no pgvector"), { code: "no_pgvector" });
  }, 60_000);
  afterAll(() => ctx.close());

  const scratch = (vectors: VectorSearch): ScratchDeps => ({
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    storeMarkdown: ctx.services.intake.storeMarkdown.bind(ctx.services.intake),
    vectors,
  });

  function searchOf(file: string) {
    const { vectors } = planSearch({ cases: allRetrieve, routeModel: MODEL, file, pgvector: true });
    expect(vectors).not.toBeNull();
    const asked = { passages: 0, queries: 0 };
    const counted: VectorSearch = {
      ...vectors!,
      passage: (t) => (asked.passages++, vectors!.passage(t)),
      query: (t) => (asked.queries++, vectors!.query(t)),
    };
    return { counted, asked };
  }

  it("gives every stored passage its vector (the intake cuts as the fixture does) and keeps access with vectors too (RET, ACL)", async () => {
    const file = await written(allRetrieve, "db-all");
    const { counted, asked } = searchOf(file);
    const results = [];
    for (const c of allRetrieve) results.push(await runRetrieve(c, scratch(counted)));
    expect(results.filter((o) => o.failures.some((f) => f.startsWith("error"))).map((o) => [o.id, o.failures])).toEqual(
      [],
    );
    // The vector lane obeys the person's rights as the full-text one does.
    expect(results.filter((o) => o.critical.length).map((o) => [o.id, o.critical])).toEqual([]);
    expect(asked.passages).toBeGreaterThanOrEqual(retrieveTexts(allRetrieve).passages.length);
    expect(asked.queries).toBeGreaterThanOrEqual(allRetrieve.length);
    const [left] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from knowledge_chunk_vectors v join tenants t on t.id = v.tenant_id where t.slug like 'eval-%'`;
    expect(left?.n).toBe(0);
  });

  it("with the fixtures of the repository, searches hybrid as a real run does: every retrieve case of A and C passes", async () => {
    const results = [];
    for (const loaded of [development, regression]) {
      const cases = retrieveCases(loaded.set, null);
      const { vectors } = planSearch({
        cases,
        routeModel: "default",
        file: fixturePath(loaded.set.kind, MODEL),
        pgvector: true,
      });
      expect(vectors?.dims).toBe(1536);
      if (!vectors) continue;
      for (const c of cases) results.push(await runRetrieve(c, scratch(vectors)));
    }
    expect(results.filter((o) => !o.passed).map((o) => [o.id, o.failures, o.critical])).toEqual([]);
  });

  it("fails a case whose stored passage has no vector in the fixture, and the report counts it", async () => {
    const c = allRetrieve[0]!;
    const file = await written(allRetrieve, "db-drift");
    const { counted } = searchOf(file);
    const missing: VectorSearch = { ...counted, passage: () => undefined };
    const o = await runRetrieve(c, scratch(missing));
    expect(o.failures).toEqual(["error:vectors_drift"]);
    const r = buildReport(
      {
        set: { kind: "development", version: "t1", minimums: {}, cases: [c] },
        sha256: "0".repeat(64),
        startedAt: CREATED,
        route: null,
        versions: { code: null, parser: null, retrieval: null, embedding: null, corpus: "k" },
        asked: [],
        temperatureSent: false,
        mascot: null,
        search: { mode: "hybrid", reason: null, degraded: false, routeModel: MODEL, fixture: null },
        leftOut: {},
        capEur: null,
        stoppedAtCap: false,
      },
      [o],
    );
    expect([r.search.drift, r.passed]).toEqual([1, false]);
  });
});
