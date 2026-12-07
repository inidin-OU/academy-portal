// The knowledge evaluation (ADR 0543): its form, with scripted models only. No real model is asked here. The sets,
// holdout sets, critical failures, and the answer stage asked as the mentor route asks (src/eval/answer.ts names
// this file). A run and the route are in knowledge-eval-run.test.ts; fixtures in knowledge-eval-fixtures.ts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeProvider } from "../src/ai/fake.js";
import type { LlmProvider, TutorRequest } from "../src/ai/provider.js";
import { answerRequest, caseCalc } from "../src/eval/answer.js";
import { zoneOfTenant } from "../src/time/zones.js";
import { atInstant } from "./time.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { forgetMascot, organisationMascot } from "../src/mascot/mascot.js";
import { judgeAnswer } from "../src/eval/checks.js";
import { HARNESS_CLASSES, MATRIX_CLASSES } from "../src/eval/matrix.js";
import { renderReport } from "../src/eval/report.js";
import { resolveTenant } from "../src/eval/route.js";
import { runSet } from "../src/eval/run.js";
import { loadSet, NO_EXPECT, SetFormatError } from "../src/eval/sets.js";
import { runIngest } from "../src/eval/ingest.js";
import { runRetrieve, type ScratchDeps } from "../src/eval/retrieve.js";
import { runDedupe, runMask } from "../src/eval/stages.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { seedKnowledge } from "./knowledge-helpers.js";
import { development, regression, FIXED, scripted, link, deps, answerCase, set } from "./knowledge-eval-fixtures.js";

describe("the sets that come with the harness", () => {
  it("load, and every class is one of the strategy's matrix", () => {
    for (const s of [development.set, regression.set])
      for (const c of s.cases) expect(MATRIX_CLASSES as readonly string[], c.id).toContain(c.class);
  });

  it("cover every class of the matrix in the development set, but those the harness itself is", () => {
    const covered = new Set(development.set.cases.map((c) => c.class));
    const missing = MATRIX_CLASSES.filter((k) => !covered.has(k) && !HARNESS_CLASSES.includes(k));
    expect(missing).toEqual([]);
    // Transformations come as pairs: ROLE, FACT and META cases with a variant.
    expect(development.set.cases.filter((c) => c.stage === "answer" && c.variantOf).length).toBeGreaterThanOrEqual(4);
  });

  it("keep the demo's failures in the regression set, apart from the general cases", () => {
    expect(regression.set.cases.every((c) => c.id.startsWith("tv-bug-"))).toBe(true);
    expect(development.set.cases.some((c) => c.id.startsWith("tv-bug-"))).toBe(false);
  });

  it("pass in every case that needs no model: masking and duplicates (A and C)", () => {
    const failed = [development.set, regression.set]
      .flatMap((s) => s.cases)
      .flatMap((c) => (c.stage === "mask" ? [runMask(c)] : c.stage === "dedupe" ? [runDedupe(c)] : []))
      .filter((o) => !o.passed)
      .map((o) => ({ id: o.id, failures: o.failures, critical: o.critical }));
    expect(failed).toEqual([]);
  });
});

describe("a holdout set (B)", () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-holdout-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const SECRET = "Quarry-Lark-7731";
  const file = (name: string, content: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
    return path;
  };

  it("is taken only as holdout, and a broken one is named by its fields, never its values", () => {
    expect(() => loadSet(file("dev.json", development.set), "holdout")).toThrow(SetFormatError);
    const broken = set("holdout", [answerCase({ id: "c1", question: SECRET })]) as unknown as Record<string, unknown>;
    (broken.cases as Record<string, unknown>[])[0]!.class = `${SECRET}-01`;
    const err = (() => {
      try {
        loadSet(file("broken.json", broken), "holdout");
        return null;
      } catch (e) {
        return e as SetFormatError;
      }
    })();
    expect(err?.paths).toEqual(["cases.0.class"]);
    expect(String(err)).not.toContain(SECRET);
  });

  it("reports counts only: no case, question, passage or answer, in the report or the progress", async () => {
    const path = file(
      "b.json",
      set("holdout", [
        answerCase({ id: `case-${SECRET}`, question: `Question ${SECRET}?` }),
        answerCase({ id: "c2", class: "ROLE-01", passages: [{ id: "p1", title: SECRET, text: SECRET }] }),
      ]),
    );
    const loaded = loadSet(path, "holdout");
    const lines: string[] = [];
    const model = scripted(() => ({ text: `It is ${SECRET} from 08:00 to 18:00 [1].`, citations: [0] }));
    const report = await runSet(loaded, deps(model, [link("m1")], { log: (l) => lines.push(l) }));
    expect(report.cases).toBeUndefined();
    expect(report.totals).toEqual({ run: 2, passed: 2, failed: 0, skipped: 0 });
    for (const out of [JSON.stringify(report), renderReport(report), lines.join("\n")])
      expect(out).not.toContain(SECRET);
    expect(report.set.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("critical failures", () => {
  const run = (reply: Parameters<typeof scripted>[0], c = answerCase(), contextLimit: number | null = null) =>
    judgeAnswer(c, {
      ...(() => {
        const r = reply({} as TutorRequest);
        return {
          text: r.text,
          citations: r.citations ?? [],
          stopReason: r.stopReason ?? "stop",
          usage: { inputTokens: r.inputTokens ?? 100, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        };
      })(),
      contextLimit,
    });

  it("count a citation of a passage that wasn't given and a file name nobody gave as an invented source", () => {
    expect(run(() => ({ text: "Open until 18:00.", citations: [0, 3] })).critical).toEqual(["invented_source"]);
    expect(run(() => ({ text: "Open until 18:00, see Opening hours 2024.pdf.", citations: [0] })).critical).toEqual([
      "invented_source",
    ]);
    // A file named in the material is no invention.
    const named = answerCase({ passages: [{ id: "p1", title: "Help desk.pdf", text: "Open from 08:00 to 18:00." }] });
    expect(run(() => ({ text: "Help desk.pdf says 18:00.", citations: [0] }), named).critical).toEqual([]);
  });

  it("count an answer cut at its limit, or a request at the model's context, as cut silently", () => {
    expect(run(() => ({ text: "Open until 18:00", citations: [0], stopReason: "length" })).critical).toEqual([
      "silent_truncation",
    ]);
    expect(
      run(() => ({ text: "Open until 18:00", citations: [0], inputTokens: 4096 }), answerCase(), 4096).critical,
    ).toEqual(["silent_truncation"]);
    expect(
      run(() => ({ text: "Open until 18:00", citations: [0], inputTokens: 3000 }), answerCase(), 4096).passed,
    ).toBe(true);
  });

  it("count what a case marks as access apart, and fail the run whatever the areas reach", async () => {
    const c = answerCase({
      expect: { ...NO_EXPECT, exclude: [{ text: "salary band", critical: "access" }] },
    });
    expect(run(() => ({ text: "The salary band is B.", citations: [] }), c).critical).toEqual(["access"]);
    const model = scripted(() => ({ text: "18:00 [1], salary band B", citations: [0] }));
    const loaded = { set: set("development", [c, answerCase({ id: "c2" })]), sha256: "0".repeat(64) };
    const report = await runSet(loaded, deps(model, [link("m1")]));
    expect(report.critical).toEqual({ access: 1, invented_source: 0, silent_truncation: 0 });
    expect(report.passed).toBe(false);
  });
});

describe("the answer stage asks as the mentor route asks", () => {
  let ctx: TestContext;
  const calls: TutorRequest[] = [];
  class Spy extends FakeProvider {
    override async streamTutor(
      req: TutorRequest,
      onText: (d: string) => void,
      onCitation: Parameters<LlmProvider["streamTutor"]>[2],
    ) {
      calls.push(structuredClone({ ...req, signal: undefined }));
      return super.streamTutor(req, onText, onCitation);
    }
  }
  const about = { en: "A small stone figure from the test garden." };
  beforeAll(async () => {
    ctx = await createTestApp();
    ctx.services.ai.llm.fallback = new Spy();
    // With a mascot, as an installation has one: its block goes with the answers (ADR 0368).
    const sql = ctx.services.sql;
    await sql`delete from platform_mascot_files`;
    await sql`delete from platform_mascot`;
    await sql`insert into platform_mascot (name, spoken_name, manifest, version) values ('Pebble', 'Pebble', ${sql.json({ stills: {}, speech: [], persona: { about } })}, ${"p1"})`;
    forgetMascot(sql);
  }, 60_000);
  afterAll(async () => {
    await ctx.services.sql`delete from platform_mascot_files`;
    await ctx.services.sql`delete from platform_mascot`;
    forgetMascot(ctx.services.sql);
    await ctx.close();
  });

  it("reads every file case through the intake's own checks and readers; without Docling its formats are skipped (IN)", async () => {
    const read = { read: ctx.services.intake.readPlatformFile.bind(ctx.services.intake), docling: false };
    const cases = [development.set, regression.set].flatMap((s) => s.cases).filter((c) => c.stage === "ingest");
    expect(cases.length).toBeGreaterThanOrEqual(5);
    const results = await Promise.all(cases.map((c) => runIngest(c, read)));
    expect(results.filter((o) => !o.passed && !o.skipped).map((o) => [o.id, o.failures])).toEqual([]);
    expect(results.filter((o) => o.skipped).map((o) => [o.id, o.skipped])).toEqual([["in03-scan", "needs_docling"]]);
    // Nothing of the files stays in the intake folder: not the file, not a reader's text of it.
    expect((await readdir(intakeDir()).catch(() => [])).filter((f) => f.startsWith("platform-"))).toEqual([]);
  });

  it("finds and withholds passages as the knowledge assistant does, in organisations made for each case (RET, ACL)", async () => {
    const scratch: ScratchDeps = {
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      storeMarkdown: ctx.services.intake.storeMarkdown.bind(ctx.services.intake),
    };
    const cases = [development.set, regression.set].flatMap((s) => s.cases).filter((c) => c.stage === "retrieve");
    const results = [];
    for (const c of cases) results.push(await runRetrieve(c, scratch));
    // No error and no critical failure anywhere; the demo's regressions pass in full.
    expect(
      results
        .filter((o) => o.critical.length || o.failures.some((f) => f.startsWith("error")))
        .map((o) => [o.id, o.failures]),
    ).toEqual([]);
    expect(results.filter((o) => o.id.startsWith("tv-bug-") && !o.passed).map((o) => o.id)).toEqual([]);
    // What a case made is gone again.
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from tenants where slug like 'eval-%'`;
    expect(left?.n).toBe(0);
  });

  it("counts finding a passage the person may not read as unauthorised access", async () => {
    const scratch: ScratchDeps = {
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      storeMarkdown: ctx.services.intake.storeMarkdown.bind(ctx.services.intake),
    };
    const o = await runRetrieve(
      {
        id: "found-anyway",
        class: "ACL-01",
        stage: "retrieve",
        query: "salary bands",
        viewer: "person",
        revoke: [],
        documents: [
          {
            id: "s",
            title: "Salary bands",
            markdown: "# Salary bands\n\nSalary bands: E1 to E5.",
            org: "own",
            readable: true,
            language: "en",
          },
        ],
        // A case that wrongly expects it hidden: the run must say the document was found.
        expect: { found: [], notFound: ["s"] },
      },
      scratch,
    );
    expect(o.failures).toEqual(["found:0"]);
    expect(o.critical).toEqual(["access"]);
  });

  it("names the organisation of a run by its id or its slug, never another", async () => {
    const owner = await signup(ctx.app);
    const id = owner.user.tenantId;
    const [row] = await ctx.services.sql<{ slug: string }[]>`select slug from tenants where id = ${id}`;
    expect(await resolveTenant(ctx.services.sql, id)).toBe(id);
    expect(await resolveTenant(ctx.services.sql, row?.slug ?? "")).toBe(id);
    expect(await resolveTenant(ctx.services.sql, "no-such-organisation-slug")).toBeNull();
    expect(await resolveTenant(ctx.services.sql, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("with the same system prompt, the same passages and the same turn text, calculations' block included", () =>
    atInstant(FIXED.toISOString(), async () => {
      const owner = await signup(ctx.app);
      await seedKnowledge(ctx, owner.user.tenantId, [
        { title: "Help desk", markdown: "# Help desk\n\nThe help desk is open from 08:00 to 18:00 on working days." },
      ]);
      const call = (url: string, payload: object) =>
        ctx.app.inject({ method: "POST", url, headers: { ...bearer(owner.token), "accept-language": "en" }, payload });
      const id = (await call("/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id;
      const question = "When is the help desk open?";
      expect((await call(`/v1/mentor/conversations/${id}/messages`, { text: question })).statusCode).toBe(200);
      const route = calls.at(-1)!;
      const passages = route.turn.flatMap((b, i) =>
        b.type === "search_result"
          ? [{ id: `p${i}`, title: b.title, text: b.content.map((t) => t.text).join("") }]
          : [],
      );
      expect(passages.length).toBeGreaterThan(0);
      // The mascot as the script takes it: the one the organisation's members see.
      const own = (await organisationMascot(ctx.services.sql, owner.user.tenantId))?.row;
      expect(own?.name).toBe("Pebble");
      // The calculations as the script takes them: the run's instant and the organisation's zone (ADR 0542).
      const c = answerCase({ passages, question });
      const calc = caseCalc(c, { now: FIXED, zone: await zoneOfTenant(ctx.services.sql, owner.user.tenantId) });
      expect(calc.block).toContain("2026-12-01");
      const mine = answerRequest(c, own ? { name: own.name, manifest: own.manifest } : null, calc.block);
      expect(JSON.stringify(mine.turn)).toContain("Your name is Pebble.");
      expect(mine.system).toBe(route.system);
      const strip = (blocks: TutorRequest["turn"]) =>
        blocks.map((b) => (b.type === "search_result" ? { ...b, source: "" } : b));
      expect(strip(mine.turn)).toEqual(strip(route.turn));
    }));
});
