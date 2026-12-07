// The block factory, continued (ADR 0505): what it stores, the check list made before writing, and repairs held
// to their unit, three rounds each. Its own file to keep kits-factory.test.ts small; fixtures in kits-factory-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KitVersionView } from "@academy/contracts";
import { type WriterBody } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { review } from "./kit-review.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { key, PAGE, block, picker, kitFactoryFixtures } from "./kits-factory-fixtures.js";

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

describe("what the factory stores (ADR 0505)", () => {
  it("sends a text over its limit back to be shortened, passes a finding on whole, and keeps the earlier review round", async () => {
    const long = `Schritt 1: ${"Lege die Datei an und prüfe sie. ".repeat(140)}`;
    const fix = `Ergänze die Ausgabe. ${"Begründung im Einzelnen. ".repeat(40)}ENDE-DES-VORSCHLAGS`;
    const repairs: string[] = [];
    let reviews = 0;
    const exercise = (task: string) => ({ ...block("<?php echo 'Hallo Welt';", "Hallo Welt").exercises[0]!, task });
    const { pick } = picker({
      write: () => ({ ...block("<?php echo 'Hallo Welt';", "Hallo Welt"), exercises: [exercise(long)] }),
      repair: (p) => {
        repairs.push(p);
        return p.includes("Over their limits")
          ? { exercises: [exercise("Lege die Datei an, prüfe sie und gib „Hallo Welt“ aus.")] }
          : {
              sections: [
                {
                  key: "intro",
                  title: "",
                  text: "Eine Variable beginnt in PHP mit $. Ihr Typ kommt vom Wert, den sie hält.",
                },
              ],
            };
      },
      review: (p) =>
        ++reviews === 1
          ? review({ intro: { status: "failed", problem: "Der Typ fehlt.", fix } }, "erste Runde")(p)
          : review({}, "zweite Runde")(p),
      claims: () => ({ verdicts: [{ key: "dollar", verdict: "supported", quote: "durch ein Dollar-Zeichen" }] }),
      security: () => ({ findings: [] }),
    });
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { sourceUrls: [PAGE], costCap: 1 })
    ).json().job.id as string;
    const job = await drain(factory(pick), jobId);
    expect(job.status).toBe("done");
    // The task went back once with its length and limit, and is stored whole, not cut.
    expect(repairs[0]).toMatch(/Over their limits:\n- exercises greet task: [\d,]+ characters, at most 4,000/);
    expect(job.log.some((l) => /sent back to be shortened/.test(l.note))).toBe(true);
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.body.exercises[0]!.task).toBe("Lege die Datei an, prüfe sie und gib „Hallo Welt“ aus.");
    // The finding reached the repair whole, past the 600 characters it was cut at before.
    expect(repairs[1]).toContain("ENDE-DES-VORSCHLAGS");
    // The second round didn't overwrite the first.
    expect(v.checks.review).toMatchObject({ passed: true, notes: expect.stringContaining("zweite Runde") });
    expect(v.checks.review!.earlier).toEqual([
      expect.objectContaining({
        passed: false,
        notes: expect.stringContaining("erste Runde"),
        results: expect.arrayContaining([expect.objectContaining({ key: "intro", passed: false })]),
      }),
    ]);
  });
});

describe("the check list (ADR 0505)", () => {
  it("is made before writing, written to, and a missing unit goes to a repair; a media unit stays for a person", async () => {
    const repairs: string[] = [];
    const writes: string[] = [];
    const extra = {
      ...block("<?php echo 'Hallo Welt';", "Hallo Welt").exercises[0]!,
      key: "zweite",
      title: "Zweite Übung",
    };
    const unit = (key: string, kind: string, title: string) => ({
      key,
      kind,
      title,
      task: `${title} liefern`,
      proofs: [],
      criteria: [`${title} ist da`],
      competencies: ["syntax"],
      dependsOn: [],
    });
    const { pick } = picker({
      checklist: () => ({
        units: [
          unit("intro", "section", "Einstieg"),
          unit("hello", "example", "Hallo"),
          unit("greet", "exercise", "Gruß"),
          unit("zweite", "exercise", "Zweite Übung"),
          unit("editor", "media", "Screenshot des Editors"),
        ],
        whole: ["Jede Kompetenz kommt vor"],
      }),
      write: (p) => (writes.push(p), block("<?php echo 'Hallo Welt';", "Hallo Welt")),
      repair: (p) => (
        repairs.push(p),
        { exercises: [...block("<?php echo 'Hallo Welt';", "Hallo Welt").exercises, extra] }
      ),
      review: review(),
      claims: () => ({ verdicts: [{ key: "dollar", verdict: "supported", quote: "durch ein Dollar-Zeichen" }] }),
      security: () => ({ findings: [] }),
    });
    const jobId = (
      await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { sourceUrls: [PAGE], costCap: 1 })
    ).json().job.id as string;
    const job = await drain(factory(pick), jobId);
    expect(job.status).toBe("done");
    // The writer got the list; the missing exercise went to a repair with its task and criteria.
    expect(writes[0]).toMatch(/The check list .*\n- section intro: Einstieg/);
    expect(repairs[0]).toContain("exercise zweite: missing from the block");
    expect(repairs[0]).toContain("Criteria: Zweite Übung ist da");
    expect(job.log.filter((l) => l.stage === "units").map((l) => l.note)).toEqual([
      "1 unit(s) missing",
      "every unit of the check list delivered; 1 media unit(s) for a person",
    ]);
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.checklist).toMatchObject({ sections: [{ key: "intro", title: "" }], by: { provider: "anthropic" } });
    expect(v.checklist!.units.map((u) => u.key)).toEqual(["intro", "hello", "greet", "zweite", "editor"]);
    expect(v.checks.units).toMatchObject({
      passed: true,
      notes: expect.stringContaining("For a person: Screenshot des Editors"),
    });
    expect(v.gaps).not.toContain("units_missing");
  });
});

describe("repairs limited by the code, three rounds per unit (ADR 0505 part 4)", () => {
  it("holds a repair to its unit, keeps a check whose parts stayed, and lets a second opinion decide after three rounds", async () => {
    const section = (p: string) => /^### section (\S+?):/m.exec(p.split("\nFor context")[0] ?? "")?.[1];
    const avoided: string[][] = [];
    const answers: ScriptedAnswers = {
      write: () => block("<?php echo 'Hallo Welt';", "Hallo Welt"),
      // The reviewer keeps finding fault with the section, whatever the repair writes.
      review: (p) => {
        const k = section(p);
        const fault = { status: "failed" as const, problem: "Der Typ hängt nicht nur am Wert.", fix: "Genauer." };
        return review(k ? { [k]: { ...fault, criterion: "Der Typ ist richtig erklärt." } } : {})(p);
      },
      // Each repair rewrites the section, and changes an exercise it wasn't asked to.
      repair: (p) => {
        const before = JSON.parse(p.slice(p.lastIndexOf("The block:\n") + "The block:\n".length)) as WriterBody;
        return {
          sections: before.sections.map((x) => ({ ...x, text: `${x.text} Genauer.` })),
          exercises: before.exercises.map((x) => ({ ...x, task: "Ganz anders." })),
        };
      },
      claims: () => ({ verdicts: [{ key: "dollar", verdict: "supported", quote: "Dollar-Zeichen" }] }),
      security: () => ({ findings: [] }),
      consensus: (p) => ({
        results: [
          { unit: section(`To review:\n${p}`) ?? "", verdict: "does_not_hold", reason: "Das Kriterium ist erfüllt." },
        ],
      }),
    };
    const pick: KitModelPicker = (task, avoid) => {
      const provider =
        task === "consensus" ? "mistral" : ["review", "claims", "security"].includes(task) ? "openai" : "anthropic";
      if (task === "consensus") avoided.push(avoid);
      return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
    };
    const jobId = (await api("POST", `/v1/admin/kits/${topicId}/blocks/output/jobs`, { costCap: 2 })).json().job
      .id as string;
    const job = await drain(factory(pick), jobId);
    expect(job.status).toBe("done");
    // The section's draft and two corrections; then a second opinion, from neither the writer nor the reviewer.
    expect(job.models).toMatchObject({ repair: { calls: 2 }, consensus: { provider: "mistral", calls: 1 } });
    expect(avoided).toEqual([["anthropic", "openai"]]);
    const notes = job.log.map((l) => `${l.stage}: ${l.note}`);
    expect(notes).toContain("repair: refused, outside the findings, kept as it was: exercises greet");
    expect(notes).toContain("run: kept from before the repair: examples, exercises unchanged");
    expect(notes).toContainEqual(
      expect.stringMatching(/^review: second opinion \(mistral\): 1 finding\(s\) don't hold/),
    );
    const v = (await api("GET", `/v1/admin/kits/versions/${job.versionId}`)).json().version as KitVersionView;
    expect(v.body.exercises[0]!.task).toBe("Gib „Hallo Welt“ aus.");
    expect(v.checks.execution).toMatchObject({ current: true, passed: true, notes: expect.stringMatching(/^Kept: /) });
    expect(v.checks.review).toMatchObject({ current: true, passed: true });
    expect(v.unitResults.find((r) => r.check === "second_opinion")).toMatchObject({
      status: "passed",
      reason: "Das Kriterium ist erfüllt.",
    });
  });
});
