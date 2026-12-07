// Course planning (ADR 0185): understanding the request with the research agent, proving claims, waiting for AI
// credit, the cost cap and failed attempts. The checked stages, budgets and pauses are in kits-plan-checks.test.ts;
// the scripted design and the factory in kits-plan-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitJobView, KitResearchView, KitTopicView, KitVersionView } from "@academy/contracts";
import { ResourcesExhaustedError } from "../src/ai/provider.js";
import { HttpError } from "../src/errors.js";
import { review } from "./kit-review.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import {
  key,
  LAW,
  understanding,
  objectives,
  structure,
  didactics,
  researchAnswers,
  searches,
  fine,
  checkOf,
  kitPlanFixtures,
} from "./kits-plan-fixtures.js";

let ctx: TestContext;
let token: string;
let topicId = "";
const { api, prompts, factory, seen, untilStop } = kitPlanFixtures(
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
  it("understands the request first, with the research agent reading the law, and stops after every step for a person", async () => {
    const f = factory({
      plan: (p) => {
        (prompts.plan ??= []).push(p);
        if (p.includes("Step 1 of the design")) return objectives;
        if (p.includes("Step 2: the structure")) return structure;
        if (p.includes("Step 3: the didactic design")) return didactics;
        return understanding;
      },
      research: researchAnswers,
      critique: seen("critique", {
        score: 84,
        summary: "stimmig",
        strengths: ["Fälle zuerst"],
        fixed: [],
        issues: [
          { severity: "low", where: "eintrag", problem: "Ein Beispiel aus dem Vertrieb wäre gut.", fix: "Ergänzen." },
        ],
      }),
    });
    const started = await api("POST", `/v1/admin/kits/${topicId}/plan`, {
      goal: "Teamleitungen führen das Verarbeitungsverzeichnis ihres Bereichs selbst",
      audience: "Teamleitungen ohne juristische Vorbildung",
      targetLevel: "intermediate",
      hours: 4,
    });
    expect(started.statusCode).toBe(201);
    const jobId = (started.json().job as KitJobView).id;

    // Step 0: the law read and understood before any planning.
    let job = await untilStop(f, jobId);
    expect(job).toMatchObject({
      status: "waiting",
      waitReason: "step",
      stepwise: true,
      output: { stage: "understand", returnTo: "understand" },
    });
    const shown = job.output!.data as {
      understanding: typeof understanding;
      research: { question: string; answer: string; sources: string[] }[];
    };
    expect(shown.understanding.context).toMatch(/Rechenschaftspflicht/);
    expect(shown.research).toEqual([
      {
        question: "Wortlaut und Zweck von Art. 30 DSGVO",
        answer: expect.stringMatching(/Verzeichnis/),
        sources: [LAW],
      },
    ]);
    expect(prompts.plan!.at(-1)).toMatch(/Jeder Verantwortliche/);
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/resume`, { costCap: 9 })).json().error).toBe(
      "kit_job_at_step",
    );

    // Sent back: the step runs again with the person's words; the research is read from what was found.
    const searchesBefore = searches;
    expect(
      (
        await api("POST", `/v1/admin/kits/jobs/${jobId}/return`, {
          feedback: "Bitte den Bezug zur Rechenschaftspflicht stärker machen.",
        })
      ).json().job.status,
    ).toBe("queued");
    job = await untilStop(f, jobId);
    expect(job.output?.stage).toBe("understand");
    expect(prompts.plan!.at(-1)).toMatch(/sent it back with: Bitte den Bezug zur Rechenschaftspflicht/);
    expect(searches).toBe(searchesBefore);

    // Objectives, structure, didactics, critique: each stops, each is approved.
    for (const stage of ["objectives", "structure", "didactics", "critique"]) {
      expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/approve`)).json().job.status).toBe("queued");
      job = await untilStop(f, jobId);
      expect(job).toMatchObject({ status: "waiting", output: { stage } });
    }
    expect(prompts.plan!.find((p) => p.includes("Step 1 of the design"))).toMatch(/What is asked, understood/);
    expect((job.output!.data as { passed: boolean; problems: string[] }).problems).toEqual([]);
    // Stage by stage, each right after it is made, then each module on its own; the understanding sent back
    // came out the same and wasn't checked again.
    expect(prompts.critique!.map(checkOf)).toEqual([
      "understanding",
      "objectives",
      "structure",
      "modules",
      "didactics",
      "module 1",
      "module 2",
    ]);
    const m1 = prompts.critique!.find((p) => checkOf(p) === "module 1")!;
    expect(m1).toMatch(/"key":"m1-grundlagen"/);
    expect(m1).not.toMatch(/"key":"eintrag","title":"Ein Eintrag Schritt/);
    expect(prompts.critique!.find((p) => checkOf(p) === "understanding")).toMatch(
      /What is asked, understood \(step 0\):\n\{.*"subject":"Das Verzeichnis/,
    );
    const verdict = job.output!.data as {
      score: number;
      modules: { key: string; score: number }[];
      issues: { scope: string }[];
    };
    expect(verdict).toMatchObject({
      score: 84,
      modules: [
        { key: "m1-grundlagen", score: 84 },
        { key: "m2-fuehren", score: 84 },
      ],
    });
    expect(verdict.issues.map((i) => i.scope)).toEqual(["m1-grundlagen", "m2-fuehren"]);
    // The exact state: every check passed once, none revised.
    expect(job.checks.map((c) => [c.key, c.status, c.rounds, c.revisions])).toEqual([
      ["understanding", "passed", 1, 0],
      ["objectives", "passed", 1, 0],
      ["structure", "passed", 1, 0],
      ["modules", "passed", 1, 0],
      ["didactics", "passed", 1, 0],
      ["module:m1-grundlagen", "passed", 1, 0],
      ["module:m2-fuehren", "passed", 1, 0],
    ]);
    expect(job.checks.at(-1)).toMatchObject({
      title: "Das Verzeichnis führen",
      score: 84,
      issues: [{ severity: "low", where: "eintrag" }],
    });

    // Approved after the critique: the design goes into the kit.
    await api("POST", `/v1/admin/kits/jobs/${jobId}/approve`);
    job = await untilStop(f, jobId);
    expect(job.status).toBe("done");
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/approve`)).json().error).toBe("kit_job_not_at_step");

    const topic = (await api("GET", `/v1/admin/kits/${topicId}`)).json().topic as KitTopicView;
    expect(topic.plan).toMatchObject({
      hours: 4,
      understanding: { subject: understanding.subject },
      objectives: { objectives: [{ key: "eintrag" }, { key: "ausnahme" }] },
    });
    expect(topic.modules.map((m) => [m.key, m.blocks])).toEqual([
      ["m1-grundlagen", ["zweck", "angaben"]],
      ["m2-fuehren", ["eintrag", "ausnahme"]],
    ]);
    const ausnahme = topic.blockList.find((b) => b.key === "ausnahme")!;
    // In the course's language: the trainers read it.
    expect(ausnahme.brief).toMatch(/Inhalt:\n- 250 Beschäftigte/);
    expect(ausnahme.brief).toMatch(/Diagramm \(flow\): Entscheidungsbaum/);
    expect(ausnahme.brief).toMatch(/Beim Schreiben recherchieren und prüfen:\n- aktuelle Stellungnahmen/);
    expect(topic.projects.map((p) => p.key)).toEqual(["eigenes-vvt"]);

    const research = (await api("GET", `/v1/admin/kits/${topicId}/research`)).json().research as KitResearchView[];
    expect(research[0]).toMatchObject({
      stage: "understand",
      question: "Wortlaut und Zweck von Art. 30 DSGVO",
      sources: [{ url: LAW, trust: "official" }],
    });
  });

  it("proves a claim without a source by the research agent, else by two other providers, and never a statement about the law without a source", async () => {
    const block = {
      objectives: ["Pflichtangaben kennen"],
      sections: [{ key: "intro", title: "", text: "Das Verzeichnis nennt Zweck, Kategorien und Fristen." }],
      examples: [],
      exercises: [],
      mistakes: [],
      questions: [],
      flashcards: [],
      claims: [
        {
          key: "vorlage",
          sentence: "Viele Aufsichtsbehörden stellen Muster für das Verzeichnis bereit.",
          kind: "default",
        },
        { key: "frist", sentence: "Das Verzeichnis muss jährlich der Aufsicht gemeldet werden.", kind: "law" },
      ],
      sources: [],
    };
    let consensus = 0;
    const f = factory({
      write: () => block,
      repair: () => block,
      research: researchAnswers,
      review: review(),
      consensus: () => ((consensus += 1), { verdict: "agrees", note: "" }),
    });
    const jobId = (await api("POST", `/v1/admin/kits/${topicId}/blocks/angaben/jobs`, { stepwise: false })).json().job
      .id as string;
    const job = await untilStop(f, jobId);
    expect(job.status).toBe("done");
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    const results = Object.fromEntries(v.checks.claims!.results.map((r) => [r.key, r]));
    expect(results.vorlage).toMatchObject({
      passed: true,
      note: "no usable source; consensus (2 of 2 agree, 2 needed): openai: agrees; mistral: agrees; web search: nothing found",
    });
    expect(results.frist).toMatchObject({
      passed: false,
      note: "open: a statement about the law needs a source; none was found",
    });
    expect(v.gaps).toContain("claims_unproven");
    expect(consensus).toBeGreaterThanOrEqual(2);
    // A repair can't find a source either: the open claim waits for a person (ADR 0414).
    expect(job.models.repair).toBeUndefined();
  });

  it("waits for AI credit without using up an attempt", async () => {
    let fail: Error | null = new ResourcesExhaustedError([
      { model: "claude-opus-5-5", error: "HTTP 400: Your credit balance is too low to access the Anthropic API." },
    ]);
    const f = factory({
      plan: (p) => {
        if (fail) throw fail;
        return p.includes("Step 1 of the design") ? objectives : understanding;
      },
      research: researchAnswers,
      critique: () => fine,
    });
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/plan`, {
        goal: "Das Verzeichnis führen",
        audience: "Teamleitungen",
        targetLevel: "intermediate",
        hours: 4,
      })
    ).json().job.id as string;
    await f.processNext();
    const job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
    // Still in the queue: no attempt used up, the next try in a quarter of an hour, the models named.
    expect(job).toMatchObject({
      status: "queued",
      stage: "understand",
      attempts: 0,
      error: expect.stringMatching(/^ai_resources: no model has credit left \(claude-opus-5-5: /),
    });
    expect(Date.parse(job.retryAt!) - Date.now()).toBeGreaterThan(10 * 60_000);
    expect(job.log.at(-1)?.note).toBe("waits for AI credit: claude-opus-5-5");
    // Topped up: the step goes on as before.
    fail = null;
    await ctx.services.sql`update kit_jobs set run_after = now() where id = ${jobId}`;
    expect(await untilStop(f, jobId)).toMatchObject({
      status: "waiting",
      error: null,
      output: { stage: "understand" },
    });
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
  });

  it("stops before a call that would take the design past its cost cap", async () => {
    // 24,000 tokens of answer at 75 € a million: about 1.80 €, far above the cap. The estimate learns
    // answers from recorded usage (ADR 0418): the short answers of this file's fake model would teach it otherwise.
    await ctx.services.sql`delete from ai_usage where feature = 'kit_plan'`;
    const f = factory(
      { plan: (p) => (p.includes("Step 1 of the design") ? objectives : understanding), research: researchAnswers },
      { input: 15, output: 75 },
    );
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/plan`, {
        goal: "Das Verzeichnis führen",
        audience: "Teamleitungen",
        targetLevel: "intermediate",
        hours: 4,
        costCap: 0.5,
      })
    ).json().job.id as string;
    const job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "waiting", waitReason: "cost" });
    expect(job.log.at(-1)?.note).toMatch(
      /^waits at its cost cap: the next call would cost about \d+\.\d\d € \(\d\.\d\d of 0\.50 € spent\)$/,
    );
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
  });

  it("shows a failed attempt and when it tries again, a hanging job, and starts a step again on a person's word", async () => {
    let fail: Error | null = new Error(
      "model output did not match the schema: the answer was cut off at the model's output limit",
    );
    const f = factory({
      plan: (p) => {
        if (fail) throw fail;
        if (p.includes("Step 1 of the design")) return objectives;
        return understanding;
      },
      research: researchAnswers,
      critique: () => fine,
    });
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/plan`, {
        goal: "Das Verzeichnis führen",
        audience: "Teamleitungen",
        targetLevel: "intermediate",
        hours: 4,
      })
    ).json().job.id as string;
    const get = async () => (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;

    // A failed attempt: still running, with the error, the attempt and when it tries again.
    await f.processNext();
    let job = await get();
    expect(job).toMatchObject({
      status: "running",
      stage: "understand",
      attempts: 1,
      maxAttempts: 3,
      stuck: false,
      error: expect.stringMatching(/cut off/),
    });
    expect(Date.parse(job.retryAt!)).toBeGreaterThan(Date.now());
    // A person doesn't wait: the step runs again now.
    fail = null;
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/retry`, {})).json().job).toMatchObject({
      status: "queued",
      attempts: 0,
      error: null,
      retryAt: null,
    });
    job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "waiting", output: { stage: "understand" } });
    // At a step there is nothing to retry; the design hasn't reached the structure.
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/retry`, {})).json().error).toBe("kit_job_not_retryable");

    // Approved; the next step hangs: due for long and no worker took it.
    await api("POST", `/v1/admin/kits/jobs/${jobId}/approve`);
    await ctx.services.sql`update kit_jobs set run_after = now() - interval '10 minutes' where id = ${jobId}`;
    job = await get();
    expect(job).toMatchObject({ status: "queued", stage: "objectives", stuck: true });
    // While a worker is at another job, a due job waits its turn: it doesn't hang.
    const [busy] = await ctx.services.sql<{ id: string }[]>`
      insert into kit_jobs (topic_id, kind, status, stage, cost_cap_eur, locked_until) values (${topicId}, 'scout', 'running', 'scout', 1, now() + interval '5 minutes') returning id
    `;
    expect((await get()).stuck).toBe(false);
    await ctx.services.sql`delete from kit_jobs where id = ${busy!.id}`;
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/retry`, { stage: "structure" })).json().error).toBe(
      "kit_job_step_not_reached",
    );
    // Back to the first step: it runs again, what it made before is replaced.
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/retry`, { stage: "understand" })).json().job).toMatchObject(
      { status: "queued", stage: "understand", stuck: false },
    );
    job = await untilStop(f, jobId);
    expect(job.output?.stage).toBe("understand");
    expect(job.log.some((l) => l.note === "started again by a person")).toBe(true);

    // A failure the job can't get past on its own: failed, and started again from there.
    await api("POST", `/v1/admin/kits/jobs/${jobId}/approve`);
    fail = new HttpError(409, "org_ai_off", "the organisation's AI is switched off");
    job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "failed", stage: "objectives", error: expect.stringMatching(/org_ai_off/) });
    fail = null;
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/retry`, {})).json().job).toMatchObject({
      status: "queued",
      stage: "objectives",
    });
    job = await untilStop(f, jobId);
    expect(job).toMatchObject({ status: "waiting", output: { stage: "objectives" } });
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
  });
});
