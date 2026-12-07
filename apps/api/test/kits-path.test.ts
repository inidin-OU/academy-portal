import { withTestKitBudget } from "./public-fixtures.js";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitJobView, KitProjectView } from "@academy/contracts";
import { HttpError } from "../src/errors.js";
import { KitFactory } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { pathTestProblems } from "../src/kits/path.js";
import { pathProblems, referenceStates } from "../src/kits/rules.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** The project path (ADR 0196): a person's project on a topic kit, with lessons, tests and reference states. */

let ctx: TestContext;
let token: string;
let topicId = "";
const key = `php-path-${randomBytes(3).toString("hex")}`;

beforeAll(async () => {
  ctx = await createTestApp();
  // An organisation's trainer (its owner) in its course factory (ADR 0245).
  token = (await signup(ctx.app)).token;
  topicId = (
    await api("POST", "/v1/admin/kits", {
      key,
      title: "PHP mit eigenem Projekt",
      labLanguage: "php",
      runtimeVersion: "8.4",
      workPath: "org_public",
    })
  ).json().topic.id;
  const competency = (k: string, requires: string[] = []) => ({
    key: k,
    title: k,
    observable: `kann ${k}`,
    level: "beginner",
    evidence: "Aufgabe",
    requires,
  });
  await api("PUT", `/v1/admin/kits/${topicId}/competencies`, {
    competencies: [
      competency("syntax"),
      competency("arrays", ["syntax"]),
      competency("forms", ["syntax"]),
      competency("pdo", ["arrays"]),
    ],
  });
  for (const [b, c] of [
    ["b-syntax", "syntax"],
    ["b-arrays", "arrays"],
    ["b-forms", "forms"],
    ["b-pdo", "pdo"],
  ] as const) {
    await api("PUT", `/v1/admin/kits/${topicId}/blocks/${b}`, {
      title: `Baustein ${c}`,
      competencies: [{ key: c, role: "teaches" }],
      brief: `Inhalt: ${c}`,
    });
  }
  const environment = { base: "php-8.4", blocks: ["phpunit", "git"], why: "Projekt mit Tests und Git" };
  await ctx.services
    .sql`update kit_topics set plan = ${ctx.services.sql.json({ goal: "PHP-Webanwendungen bauen", audience: "Einsteiger", didactics: { environment } } as never)} where id = ${topicId}`;
});
afterAll(async () => {
  const sql = ctx.services.sql;
  await sql`delete from kit_jobs where topic_id = ${topicId}`;
  await sql`delete from kit_projects where topic_id = ${topicId}`;
  await sql`delete from kit_blocks where topic_id = ${topicId}`;
  await sql`delete from kit_topics where id = ${topicId}`;
  await ctx.close();
});

function api(method: "GET" | "POST" | "PUT", url: string, payload?: object) {
  return ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload ? { payload: withTestKitBudget(method, url, payload) } : {}),
  });
}

const prompts: Record<string, string[]> = {};
function factory(answers: ScriptedAnswers) {
  const seen: ScriptedAnswers = Object.fromEntries(
    Object.entries(answers).map(([task, f]) => [task, (p: string) => ((prompts[task] ??= []).push(p), f!(p))]),
  );
  const pick: KitModelPicker = (task, avoid) => {
    if (task === "plan" || task === "write")
      return Promise.resolve({
        llm: scriptedLlm(seen, "anthropic-model"),
        provider: "anthropic",
        model: "anthropic-model",
      });
    const provider = ["openai", "mistral"].find((p) => !avoid.includes(p));
    if (!provider) return Promise.reject(new HttpError(409, "kit_no_independent_provider", "none left"));
    return Promise.resolve({ llm: scriptedLlm(seen, `${provider}-model`), provider, model: `${provider}-model` });
  };
  return new KitFactory({
    sql: ctx.services.sql,
    pick,
    sandbox: null,
    read: () => Promise.resolve(null),
    search: () => Promise.resolve({ hits: [], costEur: 0 }),
    log: { error: () => {} },
  });
}

async function untilStop(f: KitFactory, jobId: string): Promise<KitJobView> {
  for (let i = 0; i < 40; i++) {
    const job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
    if (!["queued", "running"].includes(job.status)) return job;
    await f.processNext();
  }
  throw new Error("the job didn't stop");
}

const brief = {
  title: "Rezeptbuch",
  summary: "Rezepte anlegen und speichern",
  runsAtEnd: "Eine Seite listet Rezepte aus SQLite",
  forThePerson: "Portfolio",
  fits: true,
  adjustments: [],
  alternatives: [],
  openQuestions: [],
};
const spec = {
  spec: "Die Startseite listet Rezepte.",
  features: [{ key: "list", title: "Liste", acceptance: "GET / zeigt Pfannkuchen" }],
  layout: "public/index.php, src/",
  data: "SQLite in data/app.sqlite",
};
const plan = (blocks: string[]) => ({
  basics: ["b-syntax"],
  milestones: [
    {
      key: "Rezepte als Array",
      title: "Rezepte als Array",
      goal: "Die Seite zeigt drei Rezepte",
      competencies: ["arrays"],
      blocks: ["b-arrays"],
    },
    { key: "speichern", title: "Speichern mit PDO", goal: "Rezepte kommen aus SQLite", competencies: ["pdo"], blocks },
  ],
  electives: ["b-forms"],
  rationale: "Erst Daten im Code, dann in der Datenbank.",
});
const lesson = (n: number) =>
  n === 1
    ? {
        why: "Wir zeigen Rezepte.",
        concepts: [{ block: "b-arrays", depth: "full", note: "" }],
        steps: [{ title: "Array", text: "```php\n$rezepte = [...];\n```" }],
        task: "Füge ein Rezept hinzu.",
        hints: [],
        changes: { "public/index.php": "<?php $rezepte = ['Pfannkuchen']; // SOLUTION-ONE" },
        deletes: [],
      }
    : {
        why: "Wir speichern.",
        concepts: [{ block: "b-pdo", depth: "full", note: "" }],
        steps: [],
        task: "Lege die Tabelle an.",
        hints: [],
        changes: {
          "src/Db.php": "<?php new PDO('sqlite:data/app.sqlite');",
          "public/index.php": "<?php require '../src/Db.php';",
        },
        deletes: [],
      };

describe("the project path (ADR 0196)", () => {
  it("plans a person's project on the kit: brief, spec, milestones on the graph, lessons, tests by another provider, then a template with reference states", async () => {
    let milestoneCalls = 0;
    const f = factory({
      plan: (p) => {
        if (p.includes("The kit's blocks (what each teaches)"))
          return plan(++milestoneCalls === 1 ? ["b-sessions"] : ["b-pdo"]);
        if (p.includes("The project brief:")) return spec;
        return brief;
      },
      write: (p) => lesson(p.includes("This milestone (1 of 2)") ? 1 : 2),
      tests: () => ({
        milestones: [
          {
            key: "rezepte-als-array",
            tests: [
              {
                key: "Liste zeigt",
                title: "Die Liste zeigt Pfannkuchen",
                http: [{ method: "GET", path: "/" }],
                expect: { contains: ["Pfannkuchen"] },
              },
            ],
          },
          {
            key: "speichern",
            tests: [
              {
                key: "db",
                title: "PDO wird genutzt",
                adapter: "static",
                files: [{ path: "src/Db.php", contains: ["PDO"] }],
                expect: {},
              },
            ],
          },
        ],
      }),
    });
    const started = await api("POST", `/v1/admin/kits/${topicId}/paths`, {
      projectKey: "rezeptbuch",
      idea: "Ein Rezeptbuch",
      goal: "Portfolio",
      learner: "Einsteigerin mit HTML",
      hours: 10,
      stepwise: false,
    });
    expect(started.statusCode).toBe(201);
    const jobId = (started.json().job as KitJobView).id;
    expect(
      (
        await api("POST", `/v1/admin/kits/${topicId}/paths`, {
          projectKey: "rezeptbuch",
          idea: "x",
          goal: "y",
          learner: "z",
        })
      ).json().error,
    ).toBe("kit_job_running");

    const job = await untilStop(f, jobId);
    expect(job.status).toBe("done");
    // An unknown block was asked again before anyone saw it.
    expect(milestoneCalls).toBe(2);
    expect(job.log.some((l) => l.note.includes("asked again"))).toBe(true);
    expect(job.models).toMatchObject({
      plan: { provider: "anthropic" },
      write: { provider: "anthropic", calls: 2 },
      tests: { provider: "openai" },
    });
    // The tester sees the specification and the goals, never the solution.
    expect(prompts.tests![0]).toMatch(/Die Seite zeigt drei Rezepte/);
    expect(prompts.tests![0]).not.toMatch(/SOLUTION-ONE/);
    // The second lesson builds on the files of the first.
    expect(prompts.write![1]).toMatch(/SOLUTION-ONE/);

    const project = (await api("GET", `/v1/admin/kits/${topicId}/projects/rezeptbuch`)).json()
      .project as KitProjectView;
    expect(project).toMatchObject({
      title: "Rezeptbuch",
      status: "draft",
      gaps: [],
      authors: { code: { provider: "anthropic" }, tests: { provider: "openai" } },
    });
    expect(project.path).toMatchObject({
      basics: ["b-syntax"],
      electives: ["b-forms"],
      layout: "public/index.php, src/",
    });
    expect(project.milestoneList.map((m) => [m.key, m.competencies, m.tests.map((t) => t.key)])).toEqual([
      ["rezepte-als-array", ["arrays"], ["liste-zeigt"]],
      ["speichern", ["pdo"], ["db"]],
    ]);
    expect(project.milestoneList[0]!.lesson?.task).toBe("Füge ein Rezept hinzu.");
    expect(project.milestoneList[0]!.reference).toEqual({
      "public/index.php": expect.stringContaining("SOLUTION-ONE"),
    });
    expect(project.milestoneList[1]!.reference).toEqual({
      "public/index.php": "<?php require '../src/Db.php';",
      "src/Db.php": expect.stringContaining("PDO"),
    });
  });

  it("stops after each step in step mode and runs a step again with a person's words", async () => {
    const f = factory({ plan: () => brief });
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/paths`, {
        projectKey: "vereinsliste",
        idea: "Mitgliederliste",
        goal: "Arbeit",
        learner: "Vereinskassierer",
      })
    ).json().job.id as string;
    let job = await untilStop(f, jobId);
    expect(job).toMatchObject({
      status: "waiting",
      waitReason: "step",
      output: { stage: "brief", returnTo: "brief", data: { brief: { title: "Rezeptbuch" } } },
    });
    await api("POST", `/v1/admin/kits/jobs/${jobId}/return`, {
      feedback: "Bitte eine Mitgliederliste, kein Rezeptbuch.",
    });
    job = await untilStop(f, jobId);
    expect(job.output?.stage).toBe("brief");
    expect(prompts.plan!.at(-1)).toMatch(/sent it back with: Bitte eine Mitgliederliste/);
    await api("POST", `/v1/admin/kits/jobs/${jobId}/cancel`);
  });
});

describe("the project path's rules", () => {
  const graph = [
    { key: "syntax", requires: [], mandatory: true },
    { key: "arrays", requires: ["syntax"], mandatory: true },
    { key: "pdo", requires: ["arrays"], mandatory: true },
    { key: "forms", requires: ["syntax"], mandatory: true },
  ];
  const blocks = [
    { key: "b-syntax", teaches: ["syntax"] },
    { key: "b-arrays", teaches: ["arrays"] },
    { key: "b-pdo", teaches: ["pdo"] },
    { key: "b-forms", teaches: ["forms"] },
  ];

  it("checks keys, the order on the graph, the blocks that teach, and coverage", () => {
    expect(
      pathProblems(
        {
          basics: ["b-syntax"],
          milestones: [
            { key: "a", competencies: ["arrays"], blocks: ["b-arrays"] },
            { key: "b", competencies: ["pdo"], blocks: ["b-pdo"] },
          ],
          electives: ["b-forms"],
        },
        graph,
        blocks,
      ),
    ).toEqual({ structural: [], other: [] });
    const bad = pathProblems(
      {
        basics: ["b-nope"],
        milestones: [
          { key: "a", competencies: ["pdo", "ghost"], blocks: ["b-arrays"] },
          { key: "a", competencies: [], blocks: [] },
        ],
        electives: [],
      },
      graph,
      blocks,
    );
    expect(bad.structural).toEqual([
      "the basics names the unknown block b-nope",
      "milestone a names the unknown competency ghost",
      "milestone a is given twice",
    ]);
    expect(bad.other).toEqual([
      "milestone a brings in pdo, but none of its blocks teaches it",
      "milestone a brings in pdo before arrays, which it needs",
      "mandatory competencies neither the basics, the milestones nor the electives cover: syntax, forms",
    ]);
  });

  it("builds each milestone's reference state from the lessons in order", () => {
    expect(
      referenceStates([
        { changes: { "a.php": "1", "b.php": "1" }, deletes: [] },
        { changes: { "a.php": "2" }, deletes: ["b.php"] },
        null,
        { changes: {}, deletes: [] },
      ]),
    ).toEqual([{ "a.php": "1", "b.php": "1" }, { "a.php": "2" }, null, null]);
  });

  it("holds the tests to the environment", () => {
    const env = { base: "php-8.4", blocks: ["git"] };
    const unit = { key: "u", title: "u", adapter: "unit" as const, expect: { contains: [], excludes: [] } };
    const loose = { key: "s", title: "s", adapter: "static" as const, expect: { contains: [], excludes: [] } };
    expect(pathTestProblems(["a", "b"], { a: [unit, loose], c: [] }, env)).toEqual([
      "milestone a: unit checks need a test framework in the environment (the building block phpunit)",
      "milestone a: the static test s names no file",
      "milestone b has no acceptance test",
      "tests for the unknown milestone c",
    ]);
  });
});
