import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitCompositionView, KitProjectView, KitTopicView, KitVersionView } from "@academy/contracts";
import { recordKitCheck } from "../src/kits/store.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** The topic kits (ADR 0179), in an organisation's course factory (ADR 0245): its trainers build and approve them. */

let ctx: TestContext;
let owner: string;
const key = `php-${randomBytes(3).toString("hex")}`;

beforeAll(async () => {
  ctx = await createTestApp();
  // The organisation's owner builds, approves and reads (the platform's roles left with the platform area).
  owner = (await signup(ctx.app)).token;
});
afterAll(async () => {
  // What uses a competency, block or version goes first.
  const sql = ctx.services.sql;
  const [topic] = await sql<{ id: string }[]>`select id from kit_topics where key = ${key}`;
  if (topic) {
    await sql`delete from kit_projects where topic_id = ${topic.id}`;
    await sql`delete from kit_modules where topic_id = ${topic.id}`;
    await sql`delete from kit_blocks where topic_id = ${topic.id}`;
    await sql`delete from kit_topics where id = ${topic.id}`;
  }
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const anthropic = { provider: "anthropic", model: "claude-opus-5-5" };
const openai = { provider: "openai", model: "gpt-5" };
const competency = (k: string, level: string, requires: string[] = [], mandatory = true) => ({
  key: k,
  title: k,
  observable: `setzt ${k} selbstständig ein`,
  level,
  mandatory,
  evidence: `eine kleine Aufgabe mit ${k}`,
  requires,
});
const body = (explanation = "Eine Variable beginnt mit $ und braucht keinen Typ.") => ({
  objectives: ["Variablen anlegen und ausgeben"],
  explanation,
  examples: [
    {
      key: "hello",
      title: "Hallo",
      files: { "index.php": "<?php $name = 'Welt'; echo \"Hallo $name\";" },
      expected: "Hallo Welt",
    },
  ],
  claims: [
    {
      key: "dollar",
      sentence: "Variablen beginnen in PHP mit $.",
      kind: "api",
      sourceUrl: "https://www.php.net/manual/de/language.variables.basics.php",
    },
  ],
  sources: [{ url: "https://www.php.net/manual/de/", title: "PHP-Handbuch", license: "CC BY 3.0", use: "text" }],
});
const passed = { by: null, passed: true, notes: "", results: [] };

describe("topic kits (ADR 0179)", () => {
  let topicId = "";
  let base = "";

  it("are built under a key of their own and listed", async () => {
    const created = await call(owner, "POST", "/v1/admin/kits", {
      key,
      title: "PHP",
      labLanguage: "php",
      runtimeVersion: "8.4",
    });
    expect(created.statusCode).toBe(201);
    topicId = (created.json().topic as KitTopicView).id;
    expect((await call(owner, "POST", "/v1/admin/kits", { key, title: "PHP again" })).json().error).toBe(
      "kit_key_taken",
    );

    expect((await call(owner, "GET", `/v1/admin/kits/${topicId}`)).statusCode).toBe(200);
    expect((await call(owner, "GET", "/v1/admin/kits")).json().topics.some((t: { key: string }) => t.key === key)).toBe(
      true,
    );
  });

  it("keep a competency graph without circles, with stable keys", async () => {
    const circle = await call(owner, "PUT", `/v1/admin/kits/${topicId}/competencies`, {
      competencies: [competency("a", "beginner", ["b"]), competency("b", "beginner", ["a"])],
    });
    expect(circle.statusCode).toBe(400);
    expect(circle.json().error).toBe("kit_graph_invalid");

    const graph = [
      competency("syntax", "beginner"),
      competency("variables", "beginner", ["syntax"]),
      competency("arrays", "beginner", ["variables"]),
      competency("pdo", "intermediate", ["arrays"]),
      competency("traits", "advanced", ["syntax"], false),
    ];
    const saved = await call(owner, "PUT", `/v1/admin/kits/${topicId}/competencies`, { competencies: graph });
    expect(saved.statusCode).toBe(200);
    const t = saved.json().topic as KitTopicView;
    expect(t.competencyList.map((c) => c.key)).toEqual(["syntax", "variables", "arrays", "pdo", "traits"]);
    expect(t.competencyList.find((c) => c.key === "pdo")!.requires).toEqual(["arrays"]);
  });

  it("have blocks whose versions are approved only with every check made on their text", async () => {
    expect(
      (
        await call(owner, "PUT", `/v1/admin/kits/${topicId}/blocks/variables`, {
          title: "Variablen",
          competencies: [{ key: "nope" }],
        })
      ).json().error,
    ).toBe("kit_competency_unknown");
    for (const [k, teaches] of [
      ["variables", ["syntax", "variables"]],
      ["arrays", ["arrays"]],
      ["database", ["pdo"]],
    ] as const) {
      const r = await call(owner, "PUT", `/v1/admin/kits/${topicId}/blocks/${k}`, {
        title: k,
        competencies: teaches.map((c) => ({ key: c })),
      });
      expect(r.statusCode).toBe(200);
    }

    const created = await call(owner, "POST", `/v1/admin/kits/${topicId}/blocks/variables/versions`, {
      author: anthropic,
      body: body(),
    });
    expect(created.statusCode).toBe(201);
    const v = created.json().version as KitVersionView;
    base = v.id;
    expect(v).toMatchObject({
      contentVersion: 1,
      runtimeVersion: "8.4",
      language: "de",
      variant: "base",
      status: "draft",
    });
    expect(v.gaps).toEqual(["examples_not_run", "review_missing", "claims_unproven", "copy_unchecked"]);

    const refused = await call(owner, "POST", `/v1/admin/kits/versions/${base}/approve`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      error: "kit_version_gaps",
      gaps: ["examples_not_run", "review_missing", "claims_unproven", "copy_unchecked"],
    });

    // The factory's checks; the review by the author's own provider doesn't count.
    await recordKitCheck(ctx.services.sql, base, "execution", passed);
    await recordKitCheck(ctx.services.sql, base, "claims", passed);
    await recordKitCheck(ctx.services.sql, base, "originality", passed);
    await recordKitCheck(ctx.services.sql, base, "review", {
      ...passed,
      by: { provider: "anthropic", model: "claude-sonnet-5-5" },
    });
    expect((await call(owner, "GET", `/v1/admin/kits/versions/${base}`)).json().version.gaps).toEqual([
      "review_same_provider",
    ]);
    await recordKitCheck(ctx.services.sql, base, "review", { ...passed, by: openai });

    // A changed text makes every check stale.
    await call(owner, "PUT", `/v1/admin/kits/versions/${base}`, { body: body("Variablen beginnen mit $.") });
    const stale = (await call(owner, "GET", `/v1/admin/kits/versions/${base}`)).json().version as KitVersionView;
    expect(stale.checks.review!.current).toBe(false);
    expect(stale.gaps).toEqual(["examples_not_run", "review_missing", "claims_unproven", "copy_unchecked"]);
    for (const kind of ["execution", "claims", "originality"] as const)
      await recordKitCheck(ctx.services.sql, base, kind, passed);
    await recordKitCheck(ctx.services.sql, base, "review", { ...passed, by: openai });

    const approved = await call(owner, "POST", `/v1/admin/kits/versions/${base}/approve`);
    expect(approved.statusCode).toBe(200);
    expect(approved.json().version).toMatchObject({ status: "approved", approvedBy: "Owner", gaps: [] });

    // Approved means fixed: a correction is a new version.
    expect((await call(owner, "PUT", `/v1/admin/kits/versions/${base}`, { body: body("Anders.") })).json().error).toBe(
      "kit_version_fixed",
    );
    const next = await call(owner, "POST", `/v1/admin/kits/${topicId}/blocks/variables/versions`, {
      author: anthropic,
      body: body("Fassung zwei."),
    });
    expect(next.json().version.contentVersion).toBe(2);
    expect((await call(owner, "DELETE", `/v1/admin/kits/versions/${next.json().version.id}`)).statusCode).toBe(204);
  });

  it("have variants with their own checks, based on a base version", async () => {
    expect(
      (
        await call(owner, "POST", `/v1/admin/kits/${topicId}/blocks/variables/versions`, {
          variant: "translation",
          basedOn: base,
          language: "de",
          body: body(),
        })
      ).statusCode,
    ).toBe(400);
    const r = await call(owner, "POST", `/v1/admin/kits/${topicId}/blocks/variables/versions`, {
      variant: "translation",
      basedOn: base,
      language: "en",
      author: anthropic,
      body: body("A variable starts with $."),
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().version).toMatchObject({
      contentVersion: 1,
      language: "en",
      variant: "translation",
      basedOn: base,
      status: "draft",
    });
    expect(r.json().version.gaps).toContain("review_missing");
    const again = await call(owner, "POST", `/v1/admin/kits/${topicId}/blocks/variables/versions`, {
      variant: "translation",
      basedOn: base,
      language: "en",
      body: body(),
    });
    expect(again.json().error).toBe("kit_version_exists");
  });

  it("keep a competency a block uses", async () => {
    const r = await call(owner, "PUT", `/v1/admin/kits/${topicId}/competencies`, {
      competencies: [competency("syntax", "beginner")],
    });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: "kit_competency_in_use", keys: ["arrays", "pdo", "variables"] });
  });

  it("show module blocks placed before what they need", async () => {
    const r = await call(owner, "PUT", `/v1/admin/kits/${topicId}/modules/data`, {
      title: "Daten speichern",
      goal: "Rezepte in einer Datenbank ablegen",
      blocks: ["database", "arrays"],
      finalTask: { title: "Rezepte speichern", task: "Speichere drei Rezepte und gib sie aus." },
    });
    expect(r.statusCode).toBe(200);
    const m = (r.json().topic as KitTopicView).modules.find((x) => x.key === "data")!;
    expect(m.orderGaps).toEqual([
      { block: "database", missing: ["arrays"] },
      { block: "arrays", missing: ["variables"] },
    ]);
  });

  it("have project templates approved only with tests from another provider than the code", async () => {
    const project = {
      title: "Rezeptbuch",
      summary: "Rezepte anlegen, speichern, suchen",
      spec: "Die Startseite listet alle Rezepte; ein Formular legt neue an.",
      milestones: [
        {
          key: "list",
          title: "Rezepte als Array",
          goal: "Die Seite zeigt drei Rezepte",
          competencies: ["arrays"],
          tests: [],
        },
        { key: "store", title: "Speichern mit PDO", goal: "Neue Rezepte bleiben", competencies: ["pdo"] },
      ],
      authors: { code: anthropic },
    };
    const saved = await call(owner, "PUT", `/v1/admin/kits/${topicId}/projects/recipes`, project);
    expect(saved.statusCode).toBe(200);
    expect((saved.json().project as KitProjectView).gaps).toEqual(["milestone_without_tests", "tests_author_unknown"]);
    expect((await call(owner, "POST", `/v1/admin/kits/${topicId}/projects/recipes/approve`)).json().error).toBe(
      "kit_project_gaps",
    );

    const test = (k: string) => ({
      key: k,
      title: k,
      http: [{ method: "GET", path: "/" }],
      expect: { contains: ["Rezept"], status: 200 },
    });
    const ready = {
      ...project,
      milestones: project.milestones.map((m) => ({ ...m, tests: [test(m.key)] })),
      authors: { code: anthropic, tests: openai },
    };
    await call(owner, "PUT", `/v1/admin/kits/${topicId}/projects/recipes`, ready);
    const approved = await call(owner, "POST", `/v1/admin/kits/${topicId}/projects/recipes/approve`);
    expect(approved.json().project).toMatchObject({ status: "approved", gaps: [] });
    // A change takes the approval back.
    const changed = await call(owner, "PUT", `/v1/admin/kits/${topicId}/projects/recipes`, {
      ...ready,
      title: "Mein Rezeptbuch",
    });
    expect(changed.json().project.status).toBe("draft");
  });

  it("pin compositions of approved versions, which a blocked version marks", async () => {
    const url = `/v1/admin/kits/${topicId}/projects/recipes/compositions`;
    const missing = await call(owner, "POST", url, {
      items: [
        { part: "basics", block: "variables" },
        { part: "basics", block: "arrays" },
      ],
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json()).toMatchObject({ error: "kit_version_missing", blocks: ["arrays (base, de)"] });

    const first = await call(owner, "POST", url, {
      items: [
        { part: "basics", block: "variables" },
        { part: "project", milestone: "list" },
      ],
    });
    expect(first.statusCode).toBe(201);
    const c1 = first.json().composition as KitCompositionView;
    expect(c1).toMatchObject({ number: 1, status: "current", runtimeVersion: "8.4", blocked: [] });
    expect(c1.items.map((i) => [i.part, i.block?.key ?? i.milestone?.key])).toEqual([
      ["basics", "variables"],
      ["project", "list"],
    ]);
    expect(c1.items[0]!.block).toMatchObject({ versionId: base, contentVersion: 1 });
    // pdo is mandatory and nothing teaches it; traits is optional.
    expect(c1.uncovered).toEqual(["pdo"]);

    const second = (await call(owner, "POST", url, { items: [{ part: "basics", block: "variables" }] })).json()
      .composition as KitCompositionView;
    expect(second.number).toBe(2);
    expect((await call(owner, "GET", `/v1/admin/kits/compositions/${c1.id}`)).json().composition.status).toBe(
      "superseded",
    );

    // A critical mistake: the version and its variants are blocked, the courses using it see so.
    const blocked = await call(owner, "POST", `/v1/admin/kits/versions/${base}/block`, {
      reason: "falsche Sicherheitsaussage",
    });
    expect(blocked.statusCode).toBe(200);
    expect(blocked.json().compositions.sort()).toEqual([c1.id, second.id].sort());
    expect(blocked.json().version).toMatchObject({
      status: "blocked",
      blockedReason: "falsche Sicherheitsaussage",
      usedBy: 2,
    });
    const variants = (await call(owner, "GET", `/v1/admin/kits/${topicId}/blocks/variables`)).json().block.versions as {
      variant: string;
      status: string;
    }[];
    expect(variants.every((x) => x.status === "blocked")).toBe(true);
    expect((await call(owner, "GET", `/v1/admin/kits/compositions/${second.id}`)).json().composition.blocked).toEqual([
      base,
    ]);
    expect((await call(owner, "POST", url, { items: [{ part: "basics", block: "variables" }] })).json().error).toBe(
      "kit_version_missing",
    );
  });
});
