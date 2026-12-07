// Course planning, continued: where the rules' findings go, each stage checked right after it is made (ADR 0224),
// a person after three revisions, earlier stages, the course's budget and a paused course. Its own file to keep
// kits-plan.test.ts small; these tests run in this order on the file's own topic (fixtures in kits-plan-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitJobView, KitTopicView } from "@academy/contracts";
import { KitFactory } from "../src/kits/factory.js";
import { type ScriptedAnswers } from "./scripted-llm.js";
import { locateProblems, normaliseDesign } from "../src/kits/planner.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import {
  key,
  understanding,
  objectives,
  structure,
  didactics,
  researchAnswers,
  fine,
  checkOf,
  kitPlanFixtures,
} from "./kits-plan-fixtures.js";

let ctx: TestContext;
let token: string;
let topicId = "";
const { api, prompts, factory, untilStop } = kitPlanFixtures(
  () => ctx,
  () => token,
);

beforeAll(async () => {
  ctx = await createTestApp();
  // An organisation's trainer (its owner); a topic for everyone, written in its own words (ADR 0245).
  token = (await signup(ctx.app)).token;
  topicId = (
    await api("POST", "/v1/admin/kits", {
      key,
      title: "DSGVO Art. 30: Verzeichnis von Verarbeitungstätigkeiten",
      workPath: "org_public",
    })
  ).json().topic.id;
});
afterAll(async () => {
  const sql = ctx.services.sql;
  await sql`delete from kit_projects where topic_id = ${topicId}`;
  await sql`delete from kit_modules where topic_id = ${topicId}`;
  await sql`delete from kit_blocks where topic_id = ${topicId}`;
  await sql`delete from kit_topics where id = ${topicId}`;
  await ctx.close();
});

describe("course planning (ADR 0185)", () => {
  it("places what the rules find in the module where it is fixed, the rest in the frame", () => {
    const d = normaliseDesign({ objectives, structure, didactics } as never);
    const at = locateProblems(d, [
      "block ausnahme comes before eintrag, which it needs",
      "no didactic design for 2 block(s): zweck, eintrag",
      "module m1-grundlagen names the unknown objective x",
      "milestone erster-eintrag has no automatic check",
      "the blocks add up to 3 hours, the course aims at 4",
    ]);
    expect(Object.fromEntries(at)).toEqual({
      "m2-fuehren": [
        "block ausnahme comes before eintrag, which it needs",
        "block eintrag has no didactic design",
        "milestone erster-eintrag has no automatic check",
      ],
      "m1-grundlagen": ["block zweck has no didactic design", "module m1-grundlagen names the unknown objective x"],
      course: ["the blocks add up to 3 hours, the course aims at 4"],
    });
  });

  // ── Checked stage by stage (ADR 0224) ──

  const designing = (extra: ScriptedAnswers["plan"]) => (p: string) => {
    (prompts.plan ??= []).push(p);
    const answer = extra?.(p);
    if (answer) return answer;
    if (p.includes("Step 1 of the design")) return objectives;
    if (p.includes("Step 2: the structure")) return structure;
    if (p.includes("Step 3: the didactic design")) return didactics;
    return understanding;
  };
  const m2Revised = {
    module: {
      ...structure.modules[1]!,
      blocks: [
        structure.modules[1]!.blocks[0]!,
        {
          ...structure.modules[1]!.blocks[1]!,
          outline: ["250 Beschäftigte", "Rückausnahmen nach Satz 2", "Beispiel: gelegentliche Verarbeitung"],
        },
      ],
    },
    didactics: didactics.blocks.slice(2),
    assessment: { key: "M2 Fuehren", quiz: 6, assessment: "Fallaufgabe mit Ausnahmeprüfung" },
    competencies: [],
  };
  let asked = 0;
  /** The planner's prompts of this test's design. */
  const planned = () => prompts.plan!.slice(asked);
  const run = async (f: KitFactory) => {
    asked = prompts.plan?.length ?? 0;
    const started = await api("POST", `/v1/admin/kits/${topicId}/plan`, {
      goal: "Das Verzeichnis führen",
      audience: "Teamleitungen",
      targetLevel: "intermediate",
      hours: 4,
      stepwise: false,
    });
    return untilStop(f, (started.json().job as KitJobView).id);
  };
  const thin = {
    ...fine,
    score: 55,
    summary: "Die Ausnahme ist zu dünn.",
    strengths: [],
    issues: [{ severity: "high", where: "ausnahme", problem: "Die Rückausnahmen fehlen.", fix: "Satz 2 behandeln." }],
  };

  it("checks each stage right after it is made, sends back only the stage or module at fault, and checks it again with what it found before", async () => {
    const critiques: string[] = [];
    let goal = 0;
    let m2 = 0;
    const f = factory({
      plan: designing((p) => (p.includes("Revise this module") ? m2Revised : null)),
      research: researchAnswers,
      critique: (p) => {
        critiques.push(p);
        if (checkOf(p) === "objectives" && goal++ === 0)
          return {
            ...fine,
            score: 40,
            summary: "Die Prüfung lässt ein Lernziel aus.",
            issues: [
              {
                severity: "high",
                where: "assessment",
                problem: "Die Abschlussprüfung prüft die Ausnahme nicht.",
                fix: "Eine Fallfrage zur Ausnahme.",
              },
            ],
          };
        if (checkOf(p) === "module 2" && m2++ === 0) return thin;
        return { ...fine, fixed: p.includes("Your findings on the earlier version") ? ["behoben"] : [] };
      },
    });
    const job = await run(f);
    expect(job.status).toBe("done");
    // The goal checked twice, the modules' check of m2 twice; nothing else again.
    expect(critiques.map(checkOf)).toEqual([
      "understanding",
      "objectives",
      "objectives",
      "structure",
      "modules",
      "didactics",
      "module 1",
      "module 2",
      "module 2",
    ]);
    // The objectives made anew with what the check found; checked again with its earlier findings.
    const goals = planned().filter((p) => p.includes("Step 1 of the design"));
    expect(goals).toHaveLength(2);
    expect(goals[1]).toMatch(
      /An independent check of your earlier objectives found:\n- \[serious, assessment\] Die Abschlussprüfung prüft die Ausnahme nicht\. → Eine Fallfrage zur Ausnahme\./,
    );
    expect(goals[1]).toMatch(/Your earlier objectives:/);
    expect(critiques[2]).toMatch(
      /Your findings on the earlier version \(it has been revised since\):\n- \[serious, assessment\] Die Abschlussprüfung/,
    );
    // Only m2 revised, once, with its check's findings.
    const revisions = planned().filter((p) => p.includes("Revise this module"));
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatch(/The module to revise \(2 of 2\)/);
    expect(revisions[0]).toMatch(/- \[serious, ausnahme\] Die Rückausnahmen fehlen\. → Satz 2 behandeln\./);
    expect(job.checks.map((c) => [c.key, c.status, c.rounds, c.revisions])).toEqual([
      ["understanding", "passed", 1, 0],
      ["objectives", "passed", 2, 1],
      ["structure", "passed", 1, 0],
      ["modules", "passed", 1, 0],
      ["didactics", "passed", 1, 0],
      ["module:m1-grundlagen", "passed", 1, 0],
      ["module:m2-fuehren", "passed", 2, 1],
    ]);
    expect(job.checks[1]!.fixed).toEqual(["behoben"]);
    // Each check's history (ADR 0226): the goal failed, was revised, then passed with one finding fixed.
    expect(job.checks[1]!.history!.map((e) => e.kind)).toEqual(["checked", "revised", "checked"]);
    expect(job.checks[1]!.history![0]).toMatchObject({
      kind: "checked",
      round: 1,
      status: "failed",
      score: 40,
      high: 1,
      low: 0,
      rules: 0,
      fixed: 0,
      by: "openai openai-model",
    });
    expect(job.checks[1]!.history![1]).toMatchObject({ kind: "revised", revision: 1 });
    expect(job.checks[1]!.history![2]).toMatchObject({
      kind: "checked",
      round: 2,
      status: "passed",
      score: 88,
      high: 0,
      fixed: 1,
    });
    expect(job.checks[0]!.history!.map((e) => e.kind)).toEqual(["checked"]);
    expect(job.checks[0]).not.toHaveProperty("hash");
    expect(job.brief).toMatchObject({
      goal: expect.any(String),
      audience: expect.any(String),
      hours: expect.any(Number),
      notes: expect.any(String),
    });
    expect(job.log.map((l) => l.note)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^check objectives: failed, 40\/100, 1 serious, 0 minor, 0 by the rules \(openai openai-model\)$/,
        ),
        expect.stringMatching(
          /^check objectives \(round 2\): passed, 88\/100, 0 serious, 0 minor, 0 by the rules, 1 fixed/,
        ),
        "module 2 of 2, m2-fuehren revised (anthropic anthropic-model): 2 blocks, revision 1 of 3",
      ]),
    );
    const topic = (await api("GET", `/v1/admin/kits/${topicId}`)).json().topic as KitTopicView;
    expect(topic.blockList.find((b) => b.key === "ausnahme")!.brief).toMatch(/Rückausnahmen nach Satz 2/);
    expect(topic.blockList.find((b) => b.key === "zweck")!.brief).toMatch(/- Rechenschaftspflicht/);
    expect(topic.plan).toMatchObject({
      didactics: {
        modules: [
          { key: "m1-grundlagen", quiz: 5 },
          { key: "m2-fuehren", quiz: 6 },
        ],
      },
    });
  });

  it("stops for a person after three revisions of one check, even outside step mode; a person's words revise once more, planning anew counts again, and taking it as it is goes on", async () => {
    const f = factory({
      plan: designing((p) => (p.includes("Revise this module") ? m2Revised : null)),
      research: researchAnswers,
      critique: (p) => (checkOf(p) === "module 2" ? thin : fine),
    });
    let job = await run(f);
    expect(job).toMatchObject({
      status: "waiting",
      waitReason: "step",
      stepwise: false,
      stage: "critique",
      output: {
        stage: "critique",
        returnTo: "revise",
        data: {
          passed: false,
          decision: { check: "module:m2-fuehren", title: "Das Verzeichnis führen", revisions: 3, structural: [] },
        },
      },
    });
    expect(planned().filter((p) => p.includes("Revise this module"))).toHaveLength(3);
    expect(job.checks.find((c) => c.key === "module:m2-fuehren")).toMatchObject({
      status: "decide",
      rounds: 4,
      revisions: 3,
      issues: [{ where: "ausnahme" }],
    });
    expect(job.checks.find((c) => c.key === "module:m1-grundlagen")).toMatchObject({ status: "passed", rounds: 1 });
    expect(job.log.map((l) => l.note)).toEqual(
      expect.arrayContaining([
        "check module:m2-fuehren still finds something after 3 revision(s): waits for a person to decide",
        "waits for a person's decision: take it as it is, send it back, or plan it anew",
      ]),
    );

    // Sent back with a person's words: one more revision of that module, then its check again.
    expect(
      (
        await api("POST", `/v1/admin/kits/jobs/${job.id}/return`, {
          feedback: "Bitte das Beispiel aus dem Vertrieb aufnehmen.",
        })
      ).json().job.status,
    ).toBe("queued");
    job = await untilStop(f, job.id);
    const revised = planned().filter((p) => p.includes("Revise this module"));
    expect(revised).toHaveLength(4);
    expect(revised[3]).toMatch(
      /The module to revise \(2 of 2\)[\s\S]*sent it back with: Bitte das Beispiel aus dem Vertrieb/,
    );
    expect(job).toMatchObject({
      status: "waiting",
      output: { data: { decision: { check: "module:m2-fuehren", revisions: 4 } } },
    });

    // Planned anew from the critique: every module checked again, three more revisions, then the decision again.
    expect((await api("POST", `/v1/admin/kits/jobs/${job.id}/retry`, { stage: "critique" })).json().job).toMatchObject({
      status: "queued",
      stage: "critique",
    });
    job = await untilStop(f, job.id);
    expect(job).toMatchObject({ status: "waiting", output: { data: { decision: { revisions: 3 } } } });
    expect(planned().filter((p) => p.includes("Revise this module"))).toHaveLength(7);
    expect(job.checks.find((c) => c.key === "module:m1-grundlagen")).toMatchObject({ status: "passed", rounds: 1 });

    // Taken as it is: it goes on, into the kit.
    expect((await api("POST", `/v1/admin/kits/jobs/${job.id}/approve`)).json().job.status).toBe("queued");
    job = await untilStop(f, job.id);
    expect(job.status).toBe("done");
    expect(job.checks.find((c) => c.key === "module:m2-fuehren")).toMatchObject({ status: "accepted", revisions: 3 });
    // Its whole history, also from before it was planned anew (ADR 0226).
    const rounds = ["checked", "revised", "checked", "revised", "checked", "revised", "checked", "decide"];
    expect(job.checks.find((c) => c.key === "module:m2-fuehren")!.history!.map((e) => e.kind)).toEqual([
      ...rounds,
      "returned",
      "revised",
      "checked",
      "decide",
      "reset",
      ...rounds,
      "accepted",
    ]);
    expect(job.checks.find((c) => c.key === "module:m1-grundlagen")!.history!.map((e) => e.kind)).toEqual([
      "checked",
      "reset",
      "checked",
    ]);
    const topic = (await api("GET", `/v1/admin/kits/${topicId}`)).json().topic as KitTopicView;
    expect(topic.blockList.find((b) => b.key === "ausnahme")!.brief).toMatch(/Rückausnahmen nach Satz 2/);
  });

  it("decides on an earlier stage the same way: taken as it is, the design goes on with the next stage", async () => {
    const f = factory({
      plan: designing(() => null),
      research: researchAnswers,
      critique: (p) =>
        checkOf(p) === "modules"
          ? {
              ...thin,
              issues: [
                {
                  severity: "high",
                  where: "m2-fuehren",
                  problem: "Die Ausnahme braucht ein eigenes Modul.",
                  fix: "Teilen.",
                },
              ],
            }
          : fine,
    });
    let job = await run(f);
    expect(job).toMatchObject({
      status: "waiting",
      stage: "structure",
      output: { stage: "structure", returnTo: "structure", data: { decision: { check: "modules", revisions: 3 } } },
    });
    // The structure made four times; it came out the same, so its own check stood.
    expect(planned().filter((p) => p.includes("Step 2: the structure"))).toHaveLength(4);
    expect(job.checks.slice(2, 4).map((c) => [c.key, c.status, c.rounds])).toEqual([
      ["structure", "passed", 1],
      ["modules", "decide", 4],
    ]);
    expect(job.checks.map((c) => c.key)).toEqual([
      "understanding",
      "objectives",
      "structure",
      "modules",
      "didactics",
      "module:m1-grundlagen",
      "module:m2-fuehren",
    ]);
    expect(job.checks.slice(4).every((c) => c.status === "pending")).toBe(true);
    await api("POST", `/v1/admin/kits/jobs/${job.id}/approve`);
    job = await untilStop(f, job.id);
    expect(job.status).toBe("done");
    expect(job.checks.map((c) => c.status)).toEqual([
      "passed",
      "passed",
      "passed",
      "accepted",
      "passed",
      "passed",
      "passed",
    ]);
  });

  // ── One budget per course (ADR 0410) ──

  it("stops a job at the course's budget, whatever its own cap, and goes on once the budget is raised", async () => {
    const sql = ctx.services.sql;
    const f = factory({ plan: () => understanding, research: researchAnswers, critique: () => fine });
    const spent = Number(
      (await sql<{ s: string }[]>`select coalesce(sum(cost_eur), 0) as s from kit_jobs where topic_id = ${topicId}`)[0]!
        .s,
    );
    // Everything spent already: the course's budget is used up, though the job's own cap has room.
    await sql`update kit_topics set budget_eur = ${Math.max(0.01, spent)} where id = ${topicId}`;
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/plan`, {
        goal: "Das Verzeichnis führen",
        audience: "Teamleitungen",
        targetLevel: "intermediate",
        hours: 4,
        costCap: 5,
      })
    ).json().job.id as string;
    if (spent === 0) await sql`update kit_jobs set cost_eur = 0.01 where id = ${jobId}`;
    let job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "waiting", waitReason: "cost" });
    expect(job.log.at(-1)!.note).toMatch(/course's budget/);
    // Raised: it goes on.
    await sql`update kit_topics set budget_eur = 1000 where id = ${topicId}`;
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/resume`, { costCap: 6 })).statusCode).toBe(200);
    job = await untilStop(f, jobId);
    // It went on: now at the design's first step for a person, not at the budget.
    expect(job).toMatchObject({ status: "waiting", waitReason: "step" });
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
    await sql`update kit_topics set budget_eur = null where id = ${topicId}`;
  });

  // ── A paused course (ADR 0411) ──

  it("takes no job of a paused course and goes on where it was once resumed", async () => {
    const sql = ctx.services.sql;
    const f = factory({ plan: () => understanding, research: researchAnswers, critique: () => fine });
    await sql`update kit_jobs set status = 'cancelled' where topic_id = ${topicId} and status in ('queued', 'running', 'waiting')`;
    await sql`update kit_topics set paused_at = now() where id = ${topicId}`;
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/plan`, {
        goal: "Das Verzeichnis führen",
        audience: "Teamleitungen",
        targetLevel: "intermediate",
        hours: 4,
      })
    ).json().job.id as string;
    // Other topics' jobs may be due in the shared test database: none of this course's is taken.
    for (let i = 0; i < 5 && (await f.processNext()); i++);
    const [still] = await sql<{ status: string }[]>`select status from kit_jobs where id = ${jobId}`;
    expect(still!.status).toBe("queued");
    await sql`update kit_topics set paused_at = null where id = ${topicId}`;
    const job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "waiting", waitReason: "step" });
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
  });
});
