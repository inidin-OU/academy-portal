// The block factory (ADR 0181): proving a statement without a source by voters (ADR 0420), writing, running,
// repairing and checking a block. What the factory stores, the check list and repairs per unit are in
// kits-factory-units.test.ts; the shared fixtures in kits-factory-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitJobView, KitVersionView } from "@academy/contracts";
import { HttpError } from "../src/errors.js";
import { KitFactory } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { review, unitsAsked } from "./kit-review.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { key, sandbox, PAGE, block, picker, kitFactoryFixtures } from "./kits-factory-fixtures.js";

let ctx: TestContext;
let token: string;
let topicId = "";
const { api, factory, drain } = kitFactoryFixtures(
  () => ctx,
  () => token,
);

beforeAll(async () => {
  ctx = await createTestApp();
  // An organisation's trainer (its owner); a topic for everyone, written in its own words (ADR 0245).
  token = (await signup(ctx.app)).token;

  const call = (method: "POST" | "PUT", url: string, payload: object) =>
    ctx.app.inject({ method, url, headers: bearer(token), payload });
  topicId = (
    await call("POST", "/v1/admin/kits", {
      key,
      title: "PHP",
      labLanguage: "php",
      runtimeVersion: "8.4",
      workPath: "org_public",
    })
  ).json().topic.id;
  await call("PUT", `/v1/admin/kits/${topicId}/competencies`, {
    competencies: [
      {
        key: "syntax",
        title: "Syntax",
        observable: "schreibt ein lauffähiges PHP-Skript",
        level: "beginner",
        evidence: "ein Skript, das etwas ausgibt",
      },
      {
        key: "variables",
        title: "Variablen",
        observable: "legt Variablen an und gibt sie aus",
        level: "beginner",
        evidence: "eine Ausgabe mit zwei Variablen",
        requires: ["syntax"],
      },
    ],
  });
  await call("PUT", `/v1/admin/kits/${topicId}/blocks/variables`, {
    title: "Variablen",
    competencies: [{ key: "variables" }],
  });
  await call("PUT", `/v1/admin/kits/${topicId}/blocks/output`, { title: "Ausgabe", competencies: [{ key: "syntax" }] });
});
afterAll(async () => {
  const sql = ctx.services.sql;
  await sql`delete from kit_blocks where topic_id = ${topicId}`;
  await sql`delete from kit_topics where id = ${topicId}`;
  await ctx.close();
});

describe("proving a statement without a source (ADR 0420)", () => {
  it("asks the set voters other than the author's, counts the quorum, and lets a web search contradict them", async () => {
    // Three voters set for "third review": two of three must agree; the search reads titles and snippets only.
    const votes: Record<string, (p: string) => unknown> = {
      openai: () => ({ verdict: "agrees", note: "" }),
      mistral: () => ({ verdict: "unsure", note: "weiß ich nicht" }),
      gemini: () => ({ verdict: "agrees", note: "" }),
    };
    const asked: { task: string; provider: string; avoid: string[] }[] = [];
    const block2 = {
      ...block("<?php echo 'Hallo Welt';", "Hallo Welt"),
      claims: [
        { key: "typ", sentence: "PHP prüft Typen erst zur Laufzeit.", kind: "api" as const },
        { key: "alt", sentence: "PHP 8.4 ist die erste PHP-Version überhaupt.", kind: "version" as const },
      ],
    };
    const pick: KitModelPicker = (task, avoid) => {
      const pool =
        task === "consensus" || task === "search_check"
          ? ["openai", "mistral", "gemini"]
          : task === "review" || task === "claims" || task === "security"
            ? ["openai"]
            : ["anthropic"];
      const provider = pool.find((p) => !avoid.includes(p));
      if (!provider) return Promise.reject(new HttpError(409, "kit_no_independent_provider", "none left"));
      asked.push({ task, provider, avoid });
      const answers: ScriptedAnswers = {
        write: () => block2,
        repair: () => ({}),
        review: review(),
        security: () => ({ findings: [] }),
        consensus: votes[provider],
        // With a search set up the research agent asks too: nothing to look up here.
        research: (p) =>
          p.startsWith("The step:")
            ? { questions: [] }
            : p.includes("Why it is needed")
              ? { queries: [] }
              : { found: false, answer: "", sources: [] },
        search_check: (p) =>
          p.includes("erste PHP-Version")
            ? { verdict: "contradicts", note: "PHP gibt es seit 1995" }
            : { verdict: "supports", note: "" },
      };
      return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
    };
    const searched: string[] = [];
    const f = new KitFactory({
      sql: ctx.services.sql,
      pick,
      sandbox,
      read: () => Promise.resolve(null),
      log: { error: () => {} },
      search: (q) => (
        searched.push(q),
        Promise.resolve({
          hits: [{ url: "https://example.org/a", title: "PHP", snippet: "PHP ist dynamisch typisiert." }],
          costEur: 0.005,
        })
      ),
      consensus: () => Promise.resolve({ voters: 3, agree: 2, search: true }),
    });
    const jobId = (await api("POST", `/v1/admin/kits/${topicId}/blocks/variables/jobs`, { costCap: 2 })).json().job
      .id as string;
    // The wrong statement keeps the repair going until its rounds are used up.
    let job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
    for (let i = 0; i < 80 && ["queued", "running"].includes(job.status); i++) {
      await f.processNext();
      job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
    }
    expect(job.status).toBe("done");
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    const results = Object.fromEntries(v.checks.claims!.results.map((r) => [r.key, r]));
    // Two of three agreed and the search didn't contradict: proven on the models' word.
    expect(results.typ).toMatchObject({
      passed: true,
      basis: "model",
      note: expect.stringContaining("consensus (2 of 3 agree, 2 needed)"),
    });
    expect(results.typ!.note).toContain("web search: supports");
    // The search contradicted the models: wrong, so the factory repairs it.
    expect(results.alt).toMatchObject({ passed: false, note: expect.stringContaining("web search: contradicts") });
    expect(job.models.repair?.calls).toBeGreaterThanOrEqual(1);
    // Never the author's provider, each voter once per statement; the search went out with the statement.
    expect(
      asked
        .filter((a) => a.task === "consensus")
        .every((a) => a.avoid[0] === "anthropic" && !a.avoid.slice(1).includes(a.provider)),
    ).toBe(true);
    expect(searched).toContain("PHP prüft Typen erst zur Laufzeit.");
  });

  it("leaves a statement open when fewer voters are set than the quorum needs", async () => {
    const pick: KitModelPicker = (task, avoid) => {
      const pool =
        task === "consensus" || task === "search_check"
          ? ["openai"]
          : task === "review" || task === "claims" || task === "security"
            ? ["openai"]
            : ["anthropic"];
      const provider = pool.find((p) => !avoid.includes(p));
      if (!provider) return Promise.reject(new HttpError(409, "kit_no_independent_provider", "none left"));
      const answers: ScriptedAnswers = {
        write: () => ({
          ...block("<?php echo 'Hallo Welt';", "Hallo Welt"),
          claims: [{ key: "typ", sentence: "PHP prüft Typen erst zur Laufzeit.", kind: "api" }],
        }),
        review: review(),
        security: () => ({ findings: [] }),
        consensus: () => ({ verdict: "agrees", note: "" }),
      };
      return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
    };
    const f = new KitFactory({
      sql: ctx.services.sql,
      pick,
      sandbox,
      read: () => Promise.resolve(null),
      search: null,
      log: { error: () => {} },
      consensus: () => Promise.resolve({ voters: 2, agree: 2, search: false }),
    });
    const jobId = (await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { costCap: 2 })).json().job
      .id as string;
    const job = await drain(f, jobId);
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.checks.claims!.results[0]).toMatchObject({
      passed: false,
      note: expect.stringMatching(/^open: .*only 1 of 2 voters set/),
    });
    // An open statement isn't repaired.
    expect(job.models.repair).toBeUndefined();
  });
});

describe("the block factory (ADR 0181)", () => {
  it("writes a block, runs it, repairs a wrong output, has it checked by another provider, and leaves it ready for approval", async () => {
    const prompts: Record<string, string[]> = {};
    const seen = (task: string, p: string) => ((prompts[task] ??= []).push(p), p);
    const { pick, avoided } = picker({
      // The first draft shows an output its code doesn't give.
      write: (p) => (seen("write", p), block("<?php echo 'Hallo';", "Hallo Welt")),
      repair: (p) => (seen("repair", p), block("<?php echo 'Hallo Welt';", "Hallo Welt")),
      review: (p) => (seen("review", p), review({}, "fachlich richtig; ein Beispiel mehr wäre schön")(p)),
      claims: (p) => (
        seen("claims", p),
        { verdicts: [{ key: "dollar", verdict: "supported", quote: "durch ein Dollar-Zeichen" }] }
      ),
      security: () => ({ findings: [] }),
    });
    const f = factory(pick);
    const started = await api("POST", `/v1/admin/kits/${topicId}/blocks/variables/jobs`, {
      sourceUrls: [PAGE],
      notes: "Mit Alltagsbeispielen",
      costCap: 1,
    });
    expect(started.statusCode).toBe(201);
    const jobId = (started.json().job as KitJobView).id;
    expect((await api("POST", `/v1/admin/kits/${topicId}/blocks/variables/jobs`, {})).json().error).toBe(
      "kit_job_running",
    );

    const job = await drain(f, jobId);
    expect(job).toMatchObject({ status: "done", kind: "write" });
    expect(job.models).toMatchObject({
      write: { provider: "anthropic", calls: 1 },
      repair: { provider: "anthropic", calls: 1 },
      review: { provider: "openai", calls: 1 },
      claims: { provider: "openai" },
    });
    // The check list first; after writing and after each repair the units check, then the copy check (ADR 0244, 0505).
    expect(job.log.map((l) => l.stage)).toEqual([
      "sources",
      "checklist",
      "write",
      "units",
      "originality",
      "run",
      "repair",
      "units",
      "originality",
      "run",
      "review",
      "claims",
      "security",
      "done",
    ]);
    // The writer read the page and the brief; the checkers were told to avoid the author's provider.
    expect(prompts.write![0]).toContain("Dollar-Zeichen");
    expect(prompts.write![0]).toContain("Mit Alltagsbeispielen");
    expect(prompts.write![0]).toMatch(/can already: Syntax/);
    expect(prompts.repair![0]).toMatch(/example:hello: missing "Hallo Welt"/);
    expect(avoided.every((a) => a.length === 1 && a[0] === "anthropic")).toBe(true);
    // The starting point of the exercise fails its test, as it should; the solution passes.
    expect(sandbox.runs.some((r) => r.code === "<?php\n")).toBe(true);

    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v).toMatchObject({ status: "draft", author: { provider: "anthropic", model: "anthropic-model" }, gaps: [] });
    expect(v.checks.execution).toMatchObject({ current: true, passed: true, notes: "2 of 2 passed" });
    expect(v.checks.review).toMatchObject({ current: true, passed: true, by: { provider: "openai" } });
    expect(v.checks.claims).toMatchObject({ current: true, passed: true });
    expect(v.checks.security).toMatchObject({ current: true, passed: true });
    expect(v.checks.originality).toMatchObject({
      current: true,
      passed: true,
      notes: "0 finding(s) against 1 page(s)",
    });
    expect(v.body.sources).toEqual([
      { url: PAGE, title: "PHP-Handbuch: Variablen", license: "CC BY 3.0", use: "understood" },
    ]);
    expect((await api("GET", `/v1/admin/kits/${topicId}/jobs`)).json().jobs[0].id).toBe(jobId);
  });

  it("reviews later rounds by what changed, with its findings, thinking less, and sends only claims shown wrong to a repair (ADR 0414)", async () => {
    const calls: { task: string; effort?: string; stable?: string; prompt: string }[] = [];
    let reviews = 0;
    let consensus = 0;
    const answers: ScriptedAnswers = {
      write: () => ({
        ...block("<?php echo 'Hallo Welt';", "Hallo Welt"),
        claims: [
          { key: "dollar", sentence: "Variablen beginnen in PHP mit $.", kind: "api", sourceUrl: PAGE },
          { key: "typ", sentence: "PHP prüft Typen erst zur Laufzeit.", kind: "api" },
        ],
      }),
      // The first round finds a wrong example; the repair gives back only the examples.
      review: (p) =>
        ++reviews === 1
          ? review(
              { hello: { status: "failed", problem: "Die Ausgabe fehlt.", fix: "Ausgabe ergänzen." } },
              "ein Fehler",
            )(p)
          : review({}, "behoben")(p),
      repair: () => ({
        examples: [
          {
            key: "hello",
            title: "Hallo",
            files: [{ name: "index.php", content: "<?php echo 'Hallo Welt';" }],
            expected: "Hallo Welt",
          },
        ],
      }),
      claims: () => ({ verdicts: [{ key: "dollar", verdict: "supported", quote: "durch ein Dollar-Zeichen" }] }),
      // Nothing proves the second claim and the voters can't tell: it stays open, without a repair.
      consensus: () => (consensus++, { verdict: "unsure", note: "kann ich nicht sicher sagen" }),
      security: () => ({ findings: [] }),
    };
    const pick: KitModelPicker = (task) => {
      const provider =
        task === "review" || task === "claims" || task === "security" || task === "consensus" ? "openai" : "anthropic";
      const scripted = scriptedLlm(answers, `${provider}-model`);
      const llm = {
        ...scripted,
        generateJson: (req: Parameters<typeof scripted.generateJson>[0]) => (
          calls.push({ task, effort: req.effort, stable: req.stable, prompt: req.prompt }),
          scripted.generateJson(req)
        ),
      } as typeof scripted;
      return Promise.resolve({ llm, provider, model: `${provider}-model` });
    };
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/variables/jobs`, { sourceUrls: [PAGE], costCap: 1 })
    ).json().job.id as string;
    const job = await drain(factory(pick), jobId);
    expect(job.status).toBe("done");
    expect(job.models.repair?.calls).toBe(1);

    const [first, second] = calls.filter((c) => c.task === "review");
    // Round 1 reviews every unit and the whole; round 2 only the example the repair changed, with its finding, thinking less (ADR 0505).
    expect(unitsAsked(first!.prompt)).toEqual(["intro", "hello", "greet", "_whole"]);
    expect(first!.effort).toBeUndefined();
    expect(unitsAsked(second!.prompt)).toEqual(["hello"]);
    expect(second!.prompt).toContain("Earlier finding: Die Ausgabe fehlt. Fix asked: Ausgabe ergänzen.");
    expect(second!.effort).toBe("low");
    expect(calls.find((c) => c.task === "repair")!.prompt).toContain(
      "example hello: Die Ausgabe fehlt. Why: Lernende würden es falsch lernen. Fix: Ausgabe ergänzen.",
    );
    // The pages go first, as the stable part of writing and repairing; claims are checked with little thinking.
    expect(calls.find((c) => c.task === "write")!.stable).toContain("Dollar-Zeichen");
    expect(calls.find((c) => c.task === "repair")!.stable).toContain("Dollar-Zeichen");
    expect(calls.find((c) => c.task === "claims")!.effort).toBe("low");

    // The unproven claim stays open for a person: no second repair.
    expect(consensus).toBe(1);
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.checks.review).toMatchObject({
      passed: true,
      notes: expect.stringMatching(/^Round 2: 1 unit\(s\) reviewed, 3 kept from before\. 4 passed/),
    });
    expect(v.checks.claims).toMatchObject({
      passed: false,
      notes: "1 of 2 proven, 1 open (no usable source: for a person to judge)",
    });
    expect(v.gaps).toContain("claims_unproven");
  });

  it("finds security mistakes by its rules, gives the unit its three rounds, and leaves the gaps for a person", async () => {
    const unsafe = (n: number) => block(`<?php echo 'Hallo Welt'; echo $_GET['name']; // ${n}`, "Hallo Welt");
    let n = 0;
    const { pick } = picker({
      write: () => unsafe(n++),
      repair: () => unsafe(n++),
      review: review(),
      claims: () => ({ verdicts: [{ key: "dollar", verdict: "supported", quote: "Dollar" }] }),
      security: () => ({
        findings: [{ where: "example hello", problem: "Ausgabe ohne htmlspecialchars", severity: "high" }],
      }),
    });
    const f = factory(pick);
    const jobId = (await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, {})).json().job.id as string;
    const job = await drain(f, jobId);
    expect(job.status).toBe("done");
    // The example's draft and two corrections (ADR 0505 part 4); then the finding is for a person.
    expect(job.models.repair?.calls).toBe(2);
    expect(job.log.map((l) => l.note)).toContain("after 3 rounds, for a person: hello");
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.checks.security?.passed).toBe(false);
    expect(v.checks.security?.results.map((r) => r.note)).toContain(
      "example hello, index.php: Request input printed without escaping (XSS)",
    );
    expect(v.gaps).toEqual([]);
    // Security is a gap only for a block with security claims; the failed check stays visible, and approval is a person's call.
  });

  it("checks an existing draft, waits at its cost cap, and goes on with a higher one", async () => {
    const draft = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/admin/kits/${topicId}/blocks/output/versions`,
        headers: bearer(token),
        payload: {
          author: { provider: "anthropic", model: "x" },
          body: { objectives: ["Ausgeben"], explanation: "echo gibt aus." },
        },
      })
    ).json().version.id as string;
    const { pick } = picker({ review: review() });
    const f = factory(pick);
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, {
        kind: "check",
        versionId: draft,
        costCap: 0.1,
      })
    ).json().job.id as string;
    let job = await drain(f, jobId);
    expect(job).toMatchObject({ status: "done", models: { review: { provider: "openai", calls: 1 } } });

    // The unchanged draft checked again: every unit keeps its result, no call is made (ADR 0505 part 3).
    const again = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { kind: "check", versionId: draft })
    ).json().job.id as string;
    job = await drain(f, again);
    expect(job.status).toBe("done");
    expect(job.models?.review).toBeUndefined();

    // A job that spent its cap waits before its next call: a new draft has units to review.
    const changed = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/admin/kits/${topicId}/blocks/output/versions`,
        headers: bearer(token),
        payload: {
          author: { provider: "anthropic", model: "x" },
          body: { objectives: ["Ausgeben"], explanation: "echo gibt Text aus." },
        },
      })
    ).json().version.id as string;
    const second = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, {
        kind: "check",
        versionId: changed,
        costCap: 0.1,
      })
    ).json().job.id as string;
    await ctx.services.sql`update kit_jobs set cost_eur = 0.2 where id = ${second}`;
    job = await drain(f, second);
    expect(job.status).toBe("waiting");
    expect(job.log.at(-1)?.note).toMatch(/waits at its cost cap/);
    expect((await api("POST", `/v1/admin/kits/jobs/${second}/resume`, { costCap: 0.15 })).json().error).toBe(
      "validation_failed",
    );
    expect((await api("POST", `/v1/admin/kits/jobs/${second}/resume`, { costCap: 1 })).json().job.status).toBe(
      "queued",
    );
    job = await drain(f, second);
    expect(job.status).toBe("done");
  });

  it("fails a job when no other provider can check, and cancels on request", async () => {
    const pick: KitModelPicker = (task) =>
      task === "review"
        ? Promise.reject(new HttpError(409, "kit_no_independent_provider", "no provider other than anthropic"))
        : Promise.reject(new Error("unused"));
    const draft = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/admin/kits/${topicId}/blocks/output/versions`,
        headers: bearer(token),
        payload: {
          author: { provider: "anthropic", model: "x" },
          body: { objectives: ["Ausgeben"], explanation: "print gibt aus." },
        },
      })
    ).json().version.id as string;
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { kind: "check", versionId: draft })
    ).json().job.id as string;
    const job = await drain(factory(pick), jobId);
    expect(job).toMatchObject({ status: "failed", error: expect.stringMatching(/^kit_no_independent_provider/) });

    const next = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { kind: "check", versionId: draft })
    ).json().job.id as string;
    expect((await api("POST", `/v1/admin/kits/jobs/${next}/cancel`)).json().job.status).toBe("cancelled");
    expect((await api("POST", `/v1/admin/kits/jobs/${next}/cancel`)).json().error).toBe("kit_job_finished");
  });

  it("starts no new run shortly before a maintenance lock; it starts afterwards (ADR 0284)", async () => {
    const pick: KitModelPicker = () => Promise.reject(new Error("unused"));
    const draft = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/admin/kits/${topicId}/blocks/output/versions`,
        headers: bearer(token),
        payload: {
          author: { provider: "anthropic", model: "x" },
          body: { objectives: ["Ausgeben"], explanation: "print gibt aus." },
        },
      })
    ).json().version.id as string;
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { kind: "check", versionId: draft })
    ).json().job.id as string;
    const held = new KitFactory({
      sql: ctx.services.sql,
      pick,
      sandbox,
      read: () => Promise.resolve(null),
      search: null,
      log: { error: () => {} },
      holdNew: () => Promise.resolve(true),
    });
    // Other tests' jobs may be under way; this one hasn't begun and stays as it is.
    for (let i = 0; i < 5; i++) await held.processNext();
    const [row] = await ctx.services.sql<
      { status: string; steps: number }[]
    >`select status, jsonb_array_length(log) as steps from kit_jobs where id = ${jobId}`;
    expect(row).toEqual({ status: "queued", steps: 0 });
    expect((await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`)).json().job.status).toBe("cancelled");
  });
});
