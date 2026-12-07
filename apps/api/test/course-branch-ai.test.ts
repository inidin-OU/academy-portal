import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail, CoursePath } from "@academy/contracts";
import { courseFromKit } from "../src/kits/course.js";
import { withTenant } from "../src/db/client.js";
import { deepDivesNote } from "../src/modules/mentor/deep-dives.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// Deep dives the AI side proposes or points to (ADR 0559): a kit block that teaches only optional competencies
// becomes a proposed deep dive, decided by a trainer before publishing; the learning plan points to a deep dive
// after a failed quiz; the tutor knows the deep dives the person sees, by name only.

let ctx: TestContext;
const tag = randomBytes(3).toString("hex");
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;

const body = (what: string) => ({
  objectives: [`Explain ${what}`],
  explanation: `About ${what}.`,
  examples: [],
  exercises: [],
  mistakes: [],
  questions: [
    { key: what, kind: "choice", prompt: `What is ${what}?`, options: ["This", "That"], correct: [0], why: "Because." },
  ],
  flashcards: [],
  claims: [],
  sources: [],
});

/** An organisation's kit: module M with block "core" (a mandatory competency) and "extra" (an optional one). */
async function kit(owner: AuthResponse) {
  const [topic] = await sql()<{ id: string }[]>`
    insert into kit_topics (key, title, description, language, plan, tenant_id, work_path)
    values (${`dives-${tag}-${randomBytes(2).toString("hex")}`}, 'Kit with extras', '', 'en', ${sql().json({ goal: "Know it" })},
            ${owner.user.tenantId}, 'org_internal') returning id`;
  const [module] = await sql()<{ id: string }[]>`
    insert into kit_modules (topic_id, key, title, goal, final_task, position)
    values (${topic!.id}, 'm', 'M', 'Know it', ${sql().json({ title: "Run", task: "A run", tests: [] })}, 0) returning id`;
  for (const [i, [key, mandatory]] of (
    [
      ["core", true],
      ["extra", false],
    ] as const
  ).entries()) {
    const [block] = await sql()<{ id: string }[]>`
      insert into kit_blocks (topic_id, key, title, minutes, brief)
      values (${topic!.id}, ${key}, ${`Block ${key}`}, 10, ${`Why ${key} matters`}) returning id`;
    await sql()`insert into kit_module_blocks (module_id, block_id, position) values (${module!.id}, ${block!.id}, ${i})`;
    await sql()`
      insert into kit_block_versions (block_id, content_version, language, variant, status, body, body_hash, checks, approved_at)
      values (${block!.id}, 1, 'en', 'base', 'approved', ${sql().json(body(key))}, 'x', '{}'::jsonb, now())`;
    const [competency] = await sql()<{ id: string }[]>`
      insert into kit_competencies (topic_id, key, title, observable, level, mandatory, evidence, position)
      values (${topic!.id}, ${key}, ${key}, ${`Does ${key}`}, 'beginner', ${mandatory}, 'quiz', ${i}) returning id`;
    await sql()`
      insert into kit_block_competencies (block_id, competency_id, role) values (${block!.id}, ${competency!.id}, 'teaches')`;
  }
  return topic!.id;
}

describe("deep dives the AI side proposes and points to", () => {
  it("makes a kit block with only optional competencies a proposed deep dive, decided before publishing", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { courseId } = await courseFromKit(sql(), await kit(owner), {
      tenantId: owner.user.tenantId,
      authorId: owner.user.id,
    });
    const course = await detail(owner, courseId);
    // The main path: the core block and the module's quiz of its questions only.
    expect(course.modules[0]!.learningObjects.map((lo) => lo.title)).toEqual(["Block core", "Quiz: M"]);
    expect((course.modules[0]!.learningObjects[1]!.content as { questions: unknown[] }).questions).toHaveLength(1);
    const point = course.branchPoints![0]!;
    expect(point).toMatchObject({ kind: "deepening", proposed: true, anchor: { learningObjectId: null } });
    expect(point.ways[0]).toMatchObject({ title: "Block extra", teaser: "Why extra matters" });
    expect(point.ways[0]!.learningObjects.map((lo) => lo.title)).toEqual(["Block extra"]);

    // Not published while a proposal is open.
    const refused = await call(owner, "POST", `/v1/courses/${courseId}/publish`, {});
    expect([refused.statusCode, refused.json().error]).toEqual([409, "proposals_open"]);
    // Taken over, it stays a deep dive; then the course goes out, and learners see it.
    expect((await call(owner, "PATCH", `/v1/branch-points/${point.id}`, { proposed: false })).statusCode).toBe(200);
    expect((await detail(owner, courseId)).branchPoints![0]).not.toHaveProperty("proposed");
    expect((await call(owner, "POST", `/v1/courses/${courseId}/publish`, {})).statusCode).toBeLessThan(300);
    await sql()`update courses set access = 'organisation' where id = ${courseId}`;
    expect((await detail(learner, courseId)).branchPoints!.map((p) => p.ways[0]!.title)).toEqual(["Block extra"]);
  });

  it("throws a proposal away with its lessons, and never shows one to learners", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { courseId } = await courseFromKit(sql(), await kit(owner), {
      tenantId: owner.user.tenantId,
      authorId: owner.user.id,
    });
    const point = (await detail(owner, courseId)).branchPoints![0]!;
    // Even on a published course (set by hand here), learners never see a proposal.
    await sql()`update courses set status = 'published', access = 'organisation' where id = ${courseId}`;
    expect((await detail(learner, courseId)).branchPoints).toEqual([]);
    await sql()`update courses set status = 'draft' where id = ${courseId}`;
    expect((await call(owner, "DELETE", `/v1/branch-points/${point.id}`)).statusCode).toBe(204);
    expect((await detail(owner, courseId)).branchPoints).toEqual([]);
    expect((await call(owner, "POST", `/v1/courses/${courseId}/publish`, {})).statusCode).toBeLessThan(300);
  });

  it("points to a deep dive on a skill after a failed quiz, never before, and the tutor names only those one sees", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const c = (await call(owner, "POST", "/v1/courses", { title: "Skills", summary: "" })).json().course as {
      id: string;
    };
    const m = (await call(owner, "POST", `/v1/courses/${c.id}/modules`, { title: "M" })).json().module as {
      id: string;
    };
    const skill = `dives-${tag}`;
    await sql()`insert into skills (tenant_id, key, name) values (${owner.user.tenantId}, ${skill}, 'Bandaging')`;
    const quiz = (
      await call(owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
        type: "quiz",
        title: "Quiz",
        skillTags: [skill],
        content: {
          questions: [
            {
              id: "q1",
              prompt: "Which?",
              options: [
                { id: "a", text: "A" },
                { id: "b", text: "B" },
              ],
              correctOptionIds: ["a"],
            },
          ],
          passThreshold: 1,
        },
      })
    ).json().learningObject as { id: string };
    await call(owner, "POST", `/v1/courses/${c.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: m.id,
      ways: [{ title: "More bandaging", teaser: "Special wounds" }],
    });
    const way = (await detail(owner, c.id)).branchPoints![0]!.ways[0]!;
    const deep = (
      await call(owner, "POST", `/v1/modules/${way.id}/learning-objects`, {
        type: "reading",
        title: "Head wounds",
        skillTags: [skill],
        content: { body: "Head wounds" },
      })
    ).json().learningObject as { id: string };
    await call(owner, "POST", `/v1/courses/${c.id}/publish`, {});
    await sql()`update courses set access = 'organisation' where id = ${c.id}`;
    const path = async () =>
      ((await call(learner, "GET", `/v1/courses/${c.id}/path`)).json().path as CoursePath).items.map(
        (i) => i.learningObjectId,
      );
    expect(await path()).not.toContain(deep.id);
    const failed = await call(learner, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["b"] } });
    expect(failed.json()).toMatchObject({ passed: false });
    const items = ((await call(learner, "GET", `/v1/courses/${c.id}/path`)).json().path as CoursePath).items;
    expect(items.find((i) => i.learningObjectId === deep.id)).toMatchObject({
      reason: "next",
      why: { code: "progress", skill: "Bandaging" },
    });

    // The tutor knows it by name, for the learner who sees it – not after their class switched it off.
    const note = () =>
      withTenant(sql(), { tenantId: owner.user.tenantId }, (tx) => deepDivesNote(tx, c.id, learner.user.id));
    expect(await note()).toContain('"More bandaging" (Special wounds)');
    expect(await note()).not.toContain("Head wounds");
    const klass = (await call(owner, "POST", "/v1/classes", { name: "K" })).json().class as { id: string };
    await call(owner, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] });
    await call(owner, "POST", `/v1/courses/${c.id}/assign`, { classId: klass.id });
    await sql()`update courses set access = 'restricted' where id = ${c.id}`;
    const off = await call(owner, "PUT", `/v1/classes/${klass.id}/courses/${c.id}/branches`, {
      moduleId: way.id,
      enabled: false,
    });
    expect(off.statusCode, off.body).toBe(200);
    expect(await note()).toBe("");
    expect(await path()).not.toContain(deep.id);
  });
});
