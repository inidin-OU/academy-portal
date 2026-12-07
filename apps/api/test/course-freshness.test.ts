import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseDetail, CourseFreshness } from "@academy/contracts";
import { draftedFromKnowledge } from "./knowledge-draft.js";
import { LessonRevisionRunner, notifyCourseAuthors, scanCourseSources } from "../src/knowledge/freshness.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { seedKnowledge } from "./knowledge-helpers.js";

let ctx: TestContext;
const quiet = { info() {}, warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

const deps = () => ({
  sql: ctx.services.sql,
  keyring: ctx.services.keyring,
  gateway: ctx.services.ai,
  vectors: ctx.services.vectors,
  embeddings: ctx.services.embeddings,
  log: quiet,
});
const drain = async (runner: { processNext(): Promise<boolean> }) => {
  for (let i = 0; i < 30 && (await runner.processNext()); i++);
};
const notify = () =>
  notifyCourseAuthors({
    sql: ctx.services.sql,
    mailer: ctx.services.mailer,
    hub: ctx.services.hub,
    webUrl: "https://academy.test",
    log: quiet,
  });

const docs = [
  { title: "Travel policy", markdown: "# Travel\n\nBook trains for business travel. Flights need approval." },
  { title: "Expenses guide", markdown: "# Expenses\n\nKeep receipts for expenses. Claim expenses within one month." },
];

/** A trainer's course drafted from two documents of a confirmed topic. */
async function draftedCourse() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const { documentIds } = await seedKnowledge(ctx, tenantId, docs);
  const [topic] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_topics (tenant_id, name, status) values (${tenantId}, 'Travel', 'confirmed') returning id
  `;
  for (const documentId of documentIds) {
    await ctx.services
      .sql`insert into knowledge_document_topics (tenant_id, document_id, topic_id) values (${tenantId}, ${documentId}, ${topic!.id})`;
  }
  const trainer = await addUser(ctx.app, owner, "trainer");
  const courseId = await draftedFromKnowledge(ctx, trainer, { topicIds: [topic!.id] });
  return { owner, trainer, tenantId, documentIds, courseId };
}

const freshness = async (token: string, courseId: string) =>
  (await call(token, "GET", `/v1/courses/${courseId}/freshness`)).json() as CourseFreshness;

describe("courses drafted from knowledge stay current", () => {
  it("flag lessons whose sources changed, tell their author once a day, and close when revised", async () => {
    const { owner, trainer, tenantId, documentIds, courseId } = await draftedCourse();
    await scanCourseSources(ctx.services.sql);
    expect((await freshness(trainer.token, courseId)).alerts).toEqual([]);

    // New content being analysed: nothing yet.
    await ctx.services.intake.storeMarkdown(
      tenantId,
      documentIds[0]!,
      "# Travel\n\nBook trains for business travel. Flights need approval by the manager.",
      "en",
    );
    await scanCourseSources(ctx.services.sql);
    expect((await freshness(trainer.token, courseId)).alerts).toEqual([]);

    // Released again with the new content: the lessons drawn from it are flagged.
    await ctx.services.sql`update knowledge_documents set status = 'ready' where id = ${documentIds[0]!}`;
    await scanCourseSources(ctx.services.sql);
    const flagged = await freshness(trainer.token, courseId);
    expect(flagged.alerts.length).toBeGreaterThan(0);
    expect(
      flagged.alerts.every(
        (a) => a.kind === "changed" && a.document.id === documentIds[0] && a.document.title === "Travel policy",
      ),
    ).toBe(true);
    const outdated = (await call(trainer.token, "GET", "/v1/knowledge/outdated-courses")).json().courses;
    expect(outdated).toMatchObject([
      { courseId, lessons: new Set(flagged.alerts.map((a) => a.learningObjectId)).size },
    ]);

    // The author hears of it once, not with every check.
    const mailer = ctx.services.mailer as MemoryMailer;
    const before = mailer.sent.length;
    await notify();
    const sent = mailer.sent.slice(before).filter((m) => m.to === trainer.user.email.toLowerCase());
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("Sources of");
    expect(sent[0]!.text).toContain(`/author/${courseId}`);
    await notify();
    expect(mailer.sent.slice(before).filter((m) => m.to === trainer.user.email.toLowerCase())).toHaveLength(1);

    // Drafted again from the current content, then applied: the lesson and its sources change, the alert closes.
    const lessonId = flagged.alerts[0]!.learningObjectId;
    const revise = await call(trainer.token, "POST", `/v1/courses/${courseId}/lessons/${lessonId}/revise`);
    expect(revise.statusCode).toBe(202);
    expect((await call(trainer.token, "POST", `/v1/courses/${courseId}/lessons/${lessonId}/revise`)).json().error).toBe(
      "revision_active",
    );
    await drain(new LessonRevisionRunner(deps()));
    const ready = (await freshness(trainer.token, courseId)).revisions.find((r) => r.learningObjectId === lessonId)!;
    expect(ready.status).toBe("ready");
    expect(ready.body).toContain("[1]");
    expect((await call(trainer.token, "POST", `/v1/lesson-revisions/${ready.id}/apply`)).statusCode).toBe(200);
    const course = (await call(trainer.token, "GET", `/v1/courses/${courseId}`)).json().course as CourseDetail;
    const lesson = course.modules.flatMap((m) => m.learningObjects).find((lo) => lo.id === lessonId)!;
    expect(lesson.content.body).toBe(ready.body);
    const after = await freshness(trainer.token, courseId);
    expect(after.alerts.some((a) => a.learningObjectId === lessonId)).toBe(false);
    const [hash] = await ctx.services.sql<{ same: boolean }[]>`
      select bool_and(s.content_hash = d.content_hash) as same from course_sources s join knowledge_documents d on d.id = s.document_id
      where s.learning_object_id = ${lessonId}
    `;
    expect(hash!.same).toBe(true);
    const [updated] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from outbox where tenant_id = ${tenantId} and type = 'course.updated' and payload->'data'->>'courseId' = ${courseId}
    `;
    expect(updated!.n).toBeGreaterThanOrEqual(2);

    // A removed source: the author updates the lesson and confirms it is current.
    await ctx.services.sql`delete from knowledge_documents where id = ${documentIds[1]!}`;
    await scanCourseSources(ctx.services.sql);
    const gone = (await freshness(trainer.token, courseId)).alerts.filter((a) => a.kind === "gone");
    expect(gone.length).toBeGreaterThan(0);
    expect(gone[0]!.document).toMatchObject({ id: null, title: "Expenses guide" });
    const confirmed = await call(
      trainer.token,
      "POST",
      `/v1/courses/${courseId}/lessons/${gone[0]!.learningObjectId}/confirm-current`,
    );
    expect(confirmed.json().resolved).toBeGreaterThan(0);
    await scanCourseSources(ctx.services.sql);
    expect(
      (await freshness(trainer.token, courseId)).alerts.some((a) => a.learningObjectId === gone[0]!.learningObjectId),
    ).toBe(false);

    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student.token, "GET", `/v1/courses/${courseId}/freshness`)).statusCode).toBe(403);
    expect((await call(student.token, "POST", `/v1/courses/${courseId}/lessons/${lessonId}/revise`)).statusCode).toBe(
      403,
    );
  });

  it("close by themselves when a source goes back to what the lesson was written from", async () => {
    const { trainer, documentIds, courseId } = await draftedCourse();
    const [original] = await ctx.services.sql<
      { hash: string }[]
    >`select content_hash as hash from knowledge_documents where id = ${documentIds[0]!}`;
    await ctx.services
      .sql`update knowledge_documents set content_hash = 'something-else' where id = ${documentIds[0]!}`;
    await scanCourseSources(ctx.services.sql);
    expect((await freshness(trainer.token, courseId)).alerts.length).toBeGreaterThan(0);
    await ctx.services
      .sql`update knowledge_documents set content_hash = ${original!.hash} where id = ${documentIds[0]!}`;
    await scanCourseSources(ctx.services.sql);
    expect((await freshness(trainer.token, courseId)).alerts).toEqual([]);
  });
});
