// Linked deep dives and ways: what a learner sees and may do through A, linking, copying and erasure. One part of
// the linked-course tests; what the security review found is in course-branch-links-security.test.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";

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

describe("linked deep dives and ways", () => {
  it("shows B's lessons inside A, frozen, and keeps B itself closed", async () => {
    const { author, learner, A, B, b1, quiz } = await linked();
    const view = await detail(learner, A.id);
    const way = view.branchPoints![0]!.ways[0]!;
    // Learners aren't told which course a way shows; the studio is.
    expect(way.linked).toBeUndefined();
    expect((await detail(author, A.id)).branchPoints![0]!.ways[0]!.linked).toMatchObject({
      courseId: B.id,
      versionNumber: 1,
      available: true,
    });
    expect(way.learningObjects.map((lo) => lo.id)).toEqual([b1.id, quiz.id]);
    expect(JSON.stringify(way)).not.toMatch(/correctOptionIds|Because/);
    // Learning through A works …
    expect((await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true })).statusCode).toBe(
      200,
    );
    // … B itself stays closed: the course, its progress, its lessons' own view.
    expect((await call(learner, "GET", `/v1/courses/${B.id}`)).statusCode).toBe(404);
    expect((await call(learner, "GET", `/v1/courses/${B.id}/progress`)).statusCode).toBe(404);
    const mine = (await call(learner, "GET", "/v1/me/courses")).json().courses as { course: { id: string } }[];
    expect(mine.map((c) => c.course.id)).not.toContain(B.id);
    const [done] = await sql()<{ at: Date | null }[]>`select course_completed_at(${B.id}, ${learner.user.id}) as at`;
    expect(done!.at).toBeNull();
  });

  it("grades the frozen quiz until A takes over B's newer version, after a dry run with numbers only", async () => {
    const { author, learner, A, B, quiz, way } = await linked();
    await call(author, "PATCH", `/v1/learning-objects/${quiz.id}`, {
      title: "Quiz neu",
      content: { questions: [question("b")], passThreshold: 0.5 },
    });
    await publish(author, B.id);
    const attempt = (answer: string) =>
      call(learner, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: [answer] } });
    expect((await attempt("a")).json()).toMatchObject({ passed: true });
    expect((await detail(learner, A.id)).branchPoints![0]!.ways[0]!.learningObjects[1]!.title).toBe("Quiz");
    expect((await detail(author, A.id)).branchPoints![0]!.ways[0]!.linked).toMatchObject({
      versionNumber: 1,
      latestVersionNumber: 2,
    });
    const dry = (await call(author, "POST", `/v1/modules/${way.id}/link-update`, { dryRun: true })).json();
    expect(Object.keys(dry).sort()).toEqual(["applied", "completionGained", "completionLost", "learnersWithProgress"]);
    expect((await call(author, "POST", `/v1/modules/${way.id}/link-update`, {})).json()).toMatchObject({
      applied: true,
    });
    expect((await detail(learner, A.id)).branchPoints![0]!.ways[0]!.learningObjects[1]!.title).toBe("Quiz neu");
    expect((await attempt("b")).json()).toMatchObject({ passed: true });
    expect((await call(author, "POST", `/v1/modules/${way.id}/link-update`, {})).json().error).toBe("link_up_to_date");
  });

  it("refuses to link a course with a price, in an offer, a draft, a programme or the course itself", async () => {
    const { author, A } = await linked();
    const am = (await detail(author, A.id)).modules[0]!;
    const tryLink = (courseId: string) =>
      call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
        kind: "deepening",
        anchorModuleId: am.id,
        ways: [{ title: "X", linkedCourseId: courseId }],
      });
    const make = async (title: string) => {
      const c = await course(author, title);
      await reading(author, (await module(author, c.id, "M")).id, "L");
      await publish(author, c.id);
      return c;
    };
    const priced = await make("Bepreist");
    await sql()`update courses set price_cents = 990 where id = ${priced.id}`;
    const offered = await make("Im Angebot");
    await inOffer(author, offered.id);
    const draft = await course(author, "Entwurf");
    const programme = (await call(author, "POST", "/v1/programs", { title: "Programm", summary: "" })).json()
      .program as { id: string };
    for (const id of [priced.id, offered.id, draft.id, programme.id, A.id]) {
      const r = await tryLink(id);
      expect([r.statusCode, r.json().error], id).toEqual([400, "link_not_allowed"]);
    }
  });

  it.each(["price", "offer", "withdrawn", "organisation"] as const)(
    "ends the access through A at once when B gets: %s",
    async (change) => {
      const { author, learner, A, B, b1 } = await linked();
      if (change === "price") await sql()`update courses set price_cents = 990 where id = ${B.id}`;
      if (change === "offer") await inOffer(author, B.id);
      if (change === "withdrawn") await sql()`update courses set status = 'draft' where id = ${B.id}`;
      if (change === "organisation") {
        const other = await signup(ctx.app);
        await sql()`update courses set tenant_id = ${other.user.tenantId} where id = ${B.id}`;
      }
      expect(
        (await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true })).statusCode,
      ).toBe(404);
      expect((await detail(learner, A.id)).branchPoints).toEqual([]);
      const ways = (await detail(author, A.id)).branchPoints?.[0]?.ways ?? [];
      if (change !== "organisation") expect(ways[0]!.linked!.available).toBe(false);
      const [ids] = await sql()<
        { n: number }[]
      >`select count(*)::int as n from course_lesson_ids(${A.id}) x where x = ${b1.id}`;
      expect(ids!.n).toBe(0);
    },
  );

  it("keeps B's knowledge audience: who may not read its sources doesn't see the lesson through A", async () => {
    const { learner, A, B, b1 } = await linked();
    await sql()`
      insert into course_sources (tenant_id, course_id, learning_object_id, document_title, audience_all, class_ids)
      select tenant_id, id, ${b1.id}, 'Intern', false, '{}' from courses where id = ${B.id}`;
    expect((await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true })).statusCode).toBe(
      404,
    );
    // Still listed in A's outline – the room then refuses the lesson; no content of B is given through it.
    const [rows] = await sql()<
      { n: number }[]
    >`select count(*)::int as n from linked_lesson_courses(${b1.id}, ${learner.user.id})`;
    expect(rows!.n).toBe(0);
    void A;
  });

  it("lets nobody of another organisation link, take over or copy", async () => {
    const { learner, A, B, way } = await linked();
    const stranger = await signup(ctx.app);
    const theirs = await course(stranger, "Fremd");
    const tm = await module(stranger, theirs.id, "M");
    const r1 = await call(stranger, "POST", `/v1/courses/${theirs.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: tm.id,
      ways: [{ title: "X", linkedCourseId: B.id }],
    });
    expect([r1.statusCode, r1.json().error]).toEqual([400, "link_not_allowed"]);
    expect((await call(stranger, "POST", `/v1/modules/${way.id}/link-update`, {})).statusCode).toBe(404);
    expect(
      (await call(stranger, "POST", `/v1/modules/${way.id}/copy-to`, { courseId: theirs.id, anchorModuleId: tm.id }))
        .statusCode,
    ).toBe(404);
    expect((await call(learner, "POST", `/v1/modules/${way.id}/link-update`, {})).statusCode).toBe(403);
    void A;
  });

  it("counts a linked way of a choice with B's lessons, and a way that shows B has no lessons of its own", async () => {
    const { author, learner, A, B, a1, b1, quiz } = await linked();
    const am = (await detail(author, A.id)).modules[0]!;
    const pick = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
      kind: "choice",
      anchorModuleId: am.id,
      ways: [{ title: "Eigen" }, { title: "Verknüpft", linkedCourseId: B.id }],
    });
    expect(pick.statusCode, pick.body).toBe(201);
    const linkedWay = (await detail(author, A.id)).branchPoints!.find((p) => p.kind === "choice")!.ways[1]!;
    const own = await call(author, "POST", `/v1/modules/${linkedWay.id}/learning-objects`, {
      type: "reading",
      title: "nein",
      content: { body: "nein" },
    });
    expect([own.statusCode, own.json().error]).toEqual([409, "way_is_linked"]);
    await publish(author, A.id);
    await call(learner, "PUT", `/v1/learning-objects/${a1.id}/progress`, { completed: true });
    await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    const done = async () =>
      (await sql()<{ at: Date | null }[]>`select course_completed_at(${A.id}, ${learner.user.id}) as at`)[0]!.at;
    expect(await done()).toBeNull();
    await call(learner, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["a"] } });
    expect(await done()).not.toBeNull();
    const p = (await call(learner, "GET", `/v1/courses/${A.id}/progress`)).json().progress;
    expect(p.percentComplete).toBe(100);
    expect(p.branches.find((b: { chosenWayIds: string[] }) => b.chosenWayIds.length).chosenWayIds).toEqual([
      linkedWay.id,
    ]);
  });

  it("copies a deep dive into another course, its lessons but not packages, and a linked way as the same link", async () => {
    const { author, A, B, way } = await linked();
    const own = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: (await detail(author, A.id)).modules[0]!.id,
      ways: [{ title: "Eigene Vertiefung", teaser: "Warum" }],
    });
    const ownWay = (await detail(author, A.id)).branchPoints!.find((p) => p.id === own.json().branchPointId)!.ways[0]!;
    await reading(author, ownWay.id, "Lesen");
    await call(author, "POST", `/v1/modules/${ownWay.id}/learning-objects`, {
      type: "scorm",
      title: "Paket",
      content: {},
    });
    const C = await course(author, "Ziel");
    const cm = await module(author, C.id, "Z");
    const r = await call(author, "POST", `/v1/modules/${ownWay.id}/copy-to`, { courseId: C.id, anchorModuleId: cm.id });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ copied: 1, skipped: [{ title: "Paket", type: "scorm" }] });
    const copied = (await detail(author, C.id)).branchPoints![0]!.ways[0]!;
    expect([copied.title, copied.teaser, copied.learningObjects.map((lo) => lo.title)]).toEqual([
      "Eigene Vertiefung",
      "Warum",
      ["Lesen"],
    ]);
    const link = await call(author, "POST", `/v1/modules/${way.id}/copy-to`, { courseId: C.id, anchorModuleId: cm.id });
    expect(link.statusCode, link.body).toBe(201);
    const ways = (await detail(author, C.id)).branchPoints!.map((p) => p.ways[0]!);
    expect(ways.at(-1)!.linked).toMatchObject({ courseId: B.id });
    // Copying a link into B itself would show B in B.
    const bm = (await detail(author, B.id)).modules[0]!;
    expect(
      (await call(author, "POST", `/v1/modules/${way.id}/copy-to`, { courseId: B.id, anchorModuleId: bm.id }))
        .statusCode,
    ).toBe(400);
  });

  it("gives a person their progress on linked lessons in their export, and erases it with them", async () => {
    const { author, learner, b1 } = await linked();
    await call(learner, "PUT", `/v1/learning-objects/${b1.id}/progress`, { completed: true });
    const data = (await call(learner, "GET", "/v1/me/export")).json();
    expect(data.learning.progress).toEqual([expect.objectContaining({ learningObjectId: b1.id, status: "completed" })]);
    const admin = await addUser(ctx.app, author, "org_admin");
    expect((await call(admin, "DELETE", `/v1/admin/users/${learner.user.id}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from lo_progress where user_id = ${learner.user.id}`).toHaveLength(0);
  });
});

/** Puts a course into an offer of the organisation that is not archived. */
async function inOffer(author: AuthResponse, courseId: string) {
  await sql()`
    with o as (insert into course_offers (tenant_id, snapshot, status) values (${author.user.tenantId}, '{}', 'published') returning id)
    insert into course_offer_courses (tenant_id, offer_id, course_id) select ${author.user.tenantId}, o.id, ${courseId} from o`;
}
