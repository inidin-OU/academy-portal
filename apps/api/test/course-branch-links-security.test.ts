// Linked deep dives and ways: what the security review found (labs, credentials, audiences, programmes, trainers,
// archives, training rounds). One part of the linked-course tests (see course-branch-links.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { randomUUID } from "node:crypto";
import { loadConfig } from "../src/config.js";
import { BadgeIssuer } from "../src/interop/badges.js";
import { LabRunner } from "../src/labs/runner.js";
import type { Sandbox } from "../src/labs/sandbox.js";
import { badgeHandler } from "../src/modules/badges/handler.js";

// Linked deep dives and ways (ADR 0559 addendum): whoever may learn in course A learns the linked course B's lessons
// inside A, frozen on one version of B – and gets nothing more of B. Every condition of the link holds whenever it
// is used: a price, an offer, a withdrawal or another organisation end the access at once.

let ctx: TestContext;
beforeAll(async () => {
  // Lab runs are processed by hand here (the lab case), not by background workers.
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0, externalLearners: "false" } });
});
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const question = (correct: string) => ({
  id: "q1",
  prompt: "Which?",
  options: [
    { id: "a", text: "A" },
    { id: "b", text: "B" },
  ],
  correctOptionIds: [correct],
  explanation: `Because ${correct}`,
});

async function course(author: AuthResponse, title: string) {
  return (await call(author, "POST", "/v1/courses", { title, summary: "" })).json().course as { id: string };
}
async function module(author: AuthResponse, courseId: string, title: string) {
  return (await call(author, "POST", `/v1/courses/${courseId}/modules`, { title })).json().module as { id: string };
}
async function reading(author: AuthResponse, moduleId: string, title: string) {
  return (
    await call(author, "POST", `/v1/modules/${moduleId}/learning-objects`, {
      type: "reading",
      title,
      content: { body: title },
    })
  ).json().learningObject as { id: string };
}
const publish = (author: AuthResponse, id: string) => call(author, "POST", `/v1/courses/${id}/publish`, {});
const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;

/** A (open to the organisation) with a deep dive linked to B (only for those it is assigned to): B has b1 and a quiz. */
async function linked() {
  const author = await signup(ctx.app);
  const learner = await addUser(ctx.app, author, "student");
  const B = await course(author, "Quelle");
  const bm = await module(author, B.id, "Grundlagen");
  const b1 = await reading(author, bm.id, "Erste Lektion");
  const quiz = (
    await call(author, "POST", `/v1/modules/${bm.id}/learning-objects`, {
      type: "quiz",
      title: "Quiz",
      content: { questions: [question("a")], passThreshold: 0.5 },
    })
  ).json().learningObject as { id: string };
  expect((await publish(author, B.id)).statusCode).toBeLessThan(300);
  await sql()`update courses set access = 'restricted' where id = ${B.id}`;
  const A = await course(author, "Hauptkurs");
  const am = await module(author, A.id, "Start");
  const a1 = await reading(author, am.id, "Start lesen");
  const made = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
    kind: "deepening",
    anchorModuleId: am.id,
    ways: [{ title: "Mehr dazu", linkedCourseId: B.id }],
  });
  expect(made.statusCode, made.body).toBe(201);
  expect((await publish(author, A.id)).statusCode).toBeLessThan(300);
  const way = (await detail(author, A.id)).branchPoints![0]!.ways[0]!;
  return { author, learner, A, B, a1, b1, quiz, way, bm };
}

describe("linked deep dives and ways: what the security review found", () => {
  const LAB = (expected: number) => ({
    language: "javascript",
    tests: `test("value", () => assert.equal(solution.value, ${expected}));`,
    timeoutMs: 30_000,
  });

  it("grades a lab learned through A against the frozen tests, and records it in A", async () => {
    const { author, learner, A, B, bm, way } = await linked();
    const lab = (
      await call(author, "POST", `/v1/modules/${bm.id}/learning-objects`, {
        type: "lab",
        title: "Lab",
        content: LAB(1),
      })
    ).json().learningObject as { id: string };
    await publish(author, B.id);
    expect((await call(author, "POST", `/v1/modules/${way.id}/link-update`, {})).json()).toMatchObject({
      applied: true,
    });
    // B moves on: its current tests want 2, the version A shows wants 1.
    await call(author, "PATCH", `/v1/learning-objects/${lab.id}`, { content: LAB(2) });
    await publish(author, B.id);
    const queued = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
      mode: "submit",
      code: "module.exports = { value: 1 };",
    });
    expect(queued.statusCode, queued.body).toBe(202);
    await gradeLabs();
    const run = (await call(learner, "GET", `/v1/lab-runs/${queued.json().run.id}`)).json().run;
    expect(run, JSON.stringify(run)).toMatchObject({ status: "done", passed: true });
    const events = await sql()<{ courseId: string }[]>`
      select payload -> 'data' ->> 'courseId' as course_id from outbox
      where type = 'lo.completed' and payload -> 'data' ->> 'learningObjectId' = ${lab.id}`;
    expect(events.map((e) => e.courseId)).toEqual([A.id]);
  });

  it("gives no credential of B for B's lessons done through A", async () => {
    const { learner, B, b1, quiz } = await linked();
    await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    await call(learner, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["a"] } });
    // Every lesson of B is done through A – still no credential of B: the learner may not learn in B.
    const [done] = await sql()<{ at: Date | null }[]>`select course_completed_at(${B.id}, ${learner.user.id}) as at`;
    expect(done!.at).not.toBeNull();
    const handle = badgeHandler(sql(), new BadgeIssuer(ctx.services.kms, "http://localhost:4000"), ctx.services.hub);
    await handle({
      specversion: "1.0",
      id: randomUUID(),
      source: "t",
      type: "lo.completed",
      time: new Date().toISOString(),
      datacontenttype: "application/json",
      tenantid: learner.user.tenantId,
      data: { learningObjectId: quiz.id, courseId: B.id, userId: learner.user.id },
    });
    expect(await sql()`select 1 from badges where user_id = ${learner.user.id} and course_id = ${B.id}`).toHaveLength(
      0,
    );
  });

  it("gives a learner outside B's knowledge audience nothing of B in A's outline or progress", async () => {
    const { learner, A, B, b1 } = await linked();
    await sql()`
      insert into course_sources (tenant_id, course_id, learning_object_id, document_title, audience_all, class_ids)
      select tenant_id, id, ${b1.id}, 'Intern', false, '{}' from courses where id = ${B.id}`;
    const body = (await call(learner, "GET", `/v1/courses/${A.id}`)).body;
    expect(body).not.toContain(b1.id);
    expect(body).not.toContain("Erste Lektion");
    const progress = (await call(learner, "GET", `/v1/courses/${A.id}/progress`)).json().progress;
    expect(JSON.stringify(progress)).not.toContain(b1.id);
  });

  it("tells learners nothing about which course a way shows", async () => {
    const { author, learner, A, B } = await linked();
    const body = (await call(learner, "GET", `/v1/courses/${A.id}`)).body;
    expect(body).not.toContain(B.id);
    expect(body).not.toContain("Quelle");
    // The studio still shows it.
    expect((await detail(author, A.id)).branchPoints![0]!.ways[0]!.linked).toMatchObject({ courseId: B.id });
  });

  it("links no member's personal course, and copies nothing out of or into one", async () => {
    const { author, A, way } = await linked();
    const am = (await detail(author, A.id)).modules[0]!;
    const own = await course(author, "Mein Kurs");
    const om = await module(author, own.id, "M");
    await reading(author, om.id, "L");
    await publish(author, own.id);
    await sql()`update courses set owner_user_id = ${author.user.id} where id = ${own.id}`;
    const r = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: am.id,
      ways: [{ title: "X", linkedCourseId: own.id }],
    });
    expect([r.statusCode, r.json().error]).toEqual([400, "link_not_allowed"]);
    const into = await call(author, "POST", `/v1/modules/${way.id}/copy-to`, {
      courseId: own.id,
      anchorModuleId: om.id,
    });
    expect([into.statusCode, into.json().error]).toEqual([400, "personal_course"]);
  });

  it("ends a link at once when a programme with a price, or one in an offer, takes B in", async () => {
    for (const how of ["price", "offer"] as const) {
      const { author, learner, A, B, b1 } = await linked();
      const programme = (await call(author, "POST", "/v1/programs", { title: "Paket", summary: "" })).json()
        .program as { id: string };
      const saved = await call(author, "PUT", `/v1/programs/${programme.id}/blocks`, {
        blocks: [{ title: "Teil", kind: "required", courseIds: [B.id] }],
      });
      expect(saved.statusCode, saved.body).toBe(200);
      if (how === "price") await sql()`update courses set price_cents = 1990 where id = ${programme.id}`;
      else await inOffer(author, programme.id);
      expect(
        (await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true })).statusCode,
        how,
      ).toBe(404);
      expect((await detail(learner, A.id)).branchPoints, how).toEqual([]);
    }
  });

  it("gives a submission through A to A's trainers, graded against the frozen rubric", async () => {
    const { author, learner, A, B, bm, way } = await linked();
    const trainerA = await addUser(ctx.app, author, "trainer");
    const trainerB = await addUser(ctx.app, author, "trainer");
    await sql()`update courses set created_by = ${trainerA.user.id} where id = ${A.id}`;
    await sql()`update courses set created_by = ${trainerB.user.id} where id = ${B.id}`;
    const rubric = (maxPoints: number) => ({
      instructions: "Schreiben",
      rubric: [{ id: "r1", criterion: "Inhalt", maxPoints }],
      passPoints: 1,
    });
    const task = (
      await call(author, "POST", `/v1/modules/${bm.id}/learning-objects`, {
        type: "assignment",
        title: "Aufgabe",
        content: rubric(5),
      })
    ).json().learningObject as { id: string };
    await publish(author, B.id);
    await call(author, "POST", `/v1/modules/${way.id}/link-update`, {});
    await call(author, "PATCH", `/v1/learning-objects/${task.id}`, { content: rubric(1) });
    await publish(author, B.id);
    const sent = await call(learner, "POST", `/v1/learning-objects/${task.id}/submissions`, { text: "Mein Text" });
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    const queue = async (u: AuthResponse) =>
      (await call(u, "GET", "/v1/assignments/queue")).json().submissions as {
        id: string;
        item: { courseId: string };
      }[];
    expect(await queue(trainerB)).toEqual([]);
    const theirs = await queue(trainerA);
    expect(theirs.map((s) => s.item.courseId)).toEqual([A.id]);
    // The frozen rubric allows 5 points, B's current one 1.
    const graded = await call(trainerA, "POST", `/v1/submissions/${theirs[0]!.id}/grade`, {
      decision: "pass",
      rubricScores: { r1: 4 },
    });
    expect(graded.statusCode, graded.body).toBe(200);
    expect(graded.json().submission).toMatchObject({ points: 4, maxPoints: 5, status: "passed" });
  });

  it("never shows B in a learner's archive for what they learned through A, also after the link ended", async () => {
    const { learner, B, b1 } = await linked();
    await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    await sql()`update courses set price_cents = 990 where id = ${B.id}`;
    const mine = (await call(learner, "GET", "/v1/me/courses")).json().courses as { course: { id: string } }[];
    expect(mine.map((c) => c.course.id)).not.toContain(B.id);
  });

  it("leaves a trainer's progress in B alone when they start A over", async () => {
    const { author, A, a1, b1 } = await linked();
    await call(author, "PUT", `/v1/learning-objects/${a1.id}/progress`, { completed: true });
    await call(author, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    expect((await call(author, "DELETE", `/v1/courses/${A.id}/my-progress`)).statusCode).toBe(200);
    const left = await sql()<{ id: string }[]>`
      select learning_object_id as id from lo_progress where user_id = ${author.user.id}`;
    expect(left.map((r) => r.id)).toEqual([b1.id]);
  });

  it("gives no progress for a lab whose link ended while it ran", async () => {
    const { author, learner, B, bm, way } = await linked();
    const lab = (
      await call(author, "POST", `/v1/modules/${bm.id}/learning-objects`, {
        type: "lab",
        title: "Lab",
        content: LAB(1),
      })
    ).json().learningObject as { id: string };
    await publish(author, B.id);
    await call(author, "POST", `/v1/modules/${way.id}/link-update`, {});
    const queued = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
      mode: "submit",
      code: "module.exports = { value: 1 };",
    });
    expect(queued.statusCode, queued.body).toBe(202);
    await sql()`update courses set price_cents = 990 where id = ${B.id}`;
    await gradeLabs();
    expect(
      await sql()`select 1 from lo_progress where user_id = ${learner.user.id} and learning_object_id = ${lab.id}`,
    ).toHaveLength(0);
  });

  it("starts a linked way's lessons over in a new training round, only what was learned through A", async () => {
    const { author, learner, A, B, a1, b1 } = await linked();
    // Another learner who may learn in B itself.
    const enrolled = await addUser(ctx.app, author, "student");
    await sql()`
      insert into course_enrollments (tenant_id, course_id, user_id, source)
      values (${author.user.tenantId}, ${B.id}, ${enrolled.user.id}, 'assigned')`;
    const team = (await call(author, "POST", "/v1/teams", { name: "Lager" })).json().team as { id: string };
    await call(author, "POST", `/v1/teams/${team.id}/members`, { userIds: [learner.user.id, enrolled.user.id] });
    await call(author, "POST", `/v1/teams/${team.id}/requirements`, { courseId: A.id, kind: "mandatory", dueDays: 14 });
    for (const u of [learner, enrolled]) {
      await call(u, "PUT", `/v1/learning-objects/${a1.id}/progress`, { completed: true });
      await call(u, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    }
    await call(author, "PATCH", `/v1/learning-objects/${a1.id}`, { title: "Start neu" });
    const again = await call(author, "POST", `/v1/courses/${A.id}/publish`, { changeNote: "neu", retrain: true });
    expect(again.json().retrained, again.body).toBe(2);
    const left = async (u: AuthResponse) =>
      (
        await sql()<{ id: string }[]>`select learning_object_id as id from lo_progress where user_id = ${u.user.id}`
      ).map((r) => r.id);
    expect(await left(learner)).toEqual([]);
    // What was learned in B itself stays.
    expect(await left(enrolled)).toEqual([b1.id]);
  });
});

/** Grades the queued lab runs in a sandbox that passes exactly tests that want 1 (what the version A shows asks for). */
async function gradeLabs() {
  const sandbox: Sandbox = {
    languages: async () => ["javascript"],
    execute: async (req) => {
      const passed = !!req.tests?.includes("solution.value, 1)");
      return {
        stdout: "",
        stderr: "",
        exitCode: passed ? 0 : 1,
        timedOut: false,
        durationMs: 1,
        tests: [{ name: "value", passed, message: passed ? "" : "wrong" }],
      };
    },
  };
  const runner = new LabRunner({
    sql: sql(),
    sandbox,
    hub: ctx.services.hub,
    log: { error: () => {} } as never,
    policy: { externalLearners: "false" },
  });
  while (await runner.processNext());
}

/** Puts a course into an offer of the organisation that is not archived. */
async function inOffer(author: AuthResponse, courseId: string) {
  await sql()`
    with o as (insert into course_offers (tenant_id, snapshot, status) values (${author.user.tenantId}, '{}', 'published') returning id)
    insert into course_offer_courses (tenant_id, offer_id, course_id) select ${author.user.tenantId}, o.id, ${courseId} from o`;
}
