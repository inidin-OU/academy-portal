import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail, LessonPicture } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { copyLessonPictures } from "../src/media/copy.js";
import { sweepLessonPictures, UNUSED_DAYS } from "../src/media/lesson-picture-files.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Lesson pictures in copies and links (ADR 0562 bundle 2): a deep dive copied into another course takes copies of its
 * pictures along; with the media storage full it keeps naming the original, which the sweep then keeps. A way linking
 * another course shows that course's pictures from its frozen version to whoever may learn in the linking course –
 * and to nobody else.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const DAY = 86_400_000;
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const course = async (u: AuthResponse, title: string) =>
  (await call(u, "POST", "/v1/courses", { title, summary: "" })).json().course as { id: string };
const module = async (u: AuthResponse, courseId: string, title: string) =>
  (await call(u, "POST", `/v1/courses/${courseId}/modules`, { title })).json().module as { id: string };
const reading = async (u: AuthResponse, moduleId: string, body: string) =>
  (
    await call(u, "POST", `/v1/modules/${moduleId}/learning-objects`, {
      type: "reading",
      title: "Lesen",
      content: { body },
    })
  ).json().learningObject as { id: string };
const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;
const publish = (u: AuthResponse, id: string) => call(u, "POST", `/v1/courses/${id}/publish`, {});

async function picture(u: AuthResponse, courseId: string): Promise<LessonPicture> {
  const png = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#228844" } })
    .png()
    .toBuffer();
  const res = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${courseId}/lesson-pictures`,
    headers: { ...bearer(u.token), "content-type": "image/png" },
    payload: png,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().picture as LessonPicture;
}
const served = async (u: AuthResponse, url: string) => (await call(u, "GET", url)).statusCode;

describe("lesson pictures in copies", () => {
  it("go along with a deep dive copied into another course, and stay when the original goes", async () => {
    const author = await signup(ctx.app);
    const A = await course(author, "Quelle");
    const am = await module(author, A.id, "Start");
    const made = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: am.id,
      ways: [{ title: "Vertiefung" }],
    });
    expect(made.statusCode, made.body).toBe(201);
    const way = (await detail(author, A.id)).branchPoints![0]!.ways[0]!;
    const original = await picture(author, A.id);
    await reading(
      author,
      way.id,
      `Sieh hin:\n\n![Ein Becken](${original.url})\n\nUnd noch einmal ![Ein Becken](${original.url})`,
    );
    const C = await course(author, "Ziel");
    const cm = await module(author, C.id, "Z");
    const copied = await call(author, "POST", `/v1/modules/${way.id}/copy-to`, {
      courseId: C.id,
      anchorModuleId: cm.id,
    });
    expect(copied.statusCode, copied.body).toBe(201);

    const body = String((await detail(author, C.id)).branchPoints![0]!.ways[0]!.learningObjects[0]!.content.body);
    const urls = [...body.matchAll(/\/v1\/lesson-pictures\/[^)]+/g)].map((m) => m[0]);
    expect(urls).toHaveLength(2);
    expect(new Set(urls).size).toBe(1);
    expect(urls[0]).toMatch(new RegExp(`^/v1/lesson-pictures/${author.user.tenantId}/${C.id}/`));
    const rows = await sql()<
      { source: string; width: number }[]
    >`select source, width from lesson_pictures where course_id = ${C.id}`;
    expect(rows).toEqual([{ source: "copy", width: 30 }]);
    // The original goes: the copy stays.
    expect((await call(author, "DELETE", `/v1/courses/${A.id}/lesson-pictures/${original.id}`)).statusCode).toBe(204);
    expect(await served(author, original.url)).toBe(404);
    expect(await served(author, urls[0]!)).toBe(200);
  });

  it("keep naming the original with the media storage full, and the sweep keeps that original", async () => {
    const author = await signup(ctx.app);
    const tenantId = author.user.tenantId as string;
    const A = await course(author, "Quelle");
    const C = await course(author, "Kopie");
    const original = await picture(author, A.id);
    const content = await withTenant(sql(), { tenantId }, (tx) =>
      copyLessonPictures(tx, ctx.services.store, {
        tenantId,
        courseId: C.id,
        content: { body: `![x](${original.url})` },
        copied: new Map(),
        fits: async () => false,
      }),
    );
    expect(content).toEqual({ body: `![x](${original.url})` });
    expect(await sql()`select 1 from lesson_pictures where course_id = ${C.id}`).toHaveLength(0);
    // The copy's lesson names it, the original's doesn't (any more): it stays.
    const cm = await module(author, C.id, "Z");
    await reading(author, cm.id, String(content.body));
    const start = new Date("2026-01-01T12:00:00Z");
    await sql()`update lesson_pictures set created_at = ${new Date(start.getTime() - 2 * DAY)} where id = ${original.id}`;
    await sweepLessonPictures(sql(), ctx.services.store, start);
    await sweepLessonPictures(sql(), ctx.services.store, new Date(start.getTime() + (UNUSED_DAYS + 1) * DAY));
    expect(
      await sql()`select 1 from lesson_pictures where id = ${original.id} and unreferenced_since is null`,
    ).toHaveLength(1);
  });

  it("don't copy another organisation's picture a text names", async () => {
    const author = await signup(ctx.app);
    const tenantId = author.user.tenantId as string;
    const other = await signup(ctx.app);
    const theirs = await picture(other, (await course(other, "Fremd")).id);
    const C = await course(author, "Kopie");
    const content = await withTenant(sql(), { tenantId }, (tx) =>
      copyLessonPictures(tx, ctx.services.store, {
        tenantId,
        courseId: C.id,
        content: { body: `![x](${theirs.url})` },
        copied: new Map(),
      }),
    );
    expect(content).toEqual({ body: `![x](${theirs.url})` });
    expect(await sql()`select 1 from lesson_pictures where course_id = ${C.id}`).toHaveLength(0);
  });
});

describe("lesson pictures of a linked course", () => {
  /** A (open to the organisation) with a deep dive linked to B (restricted): B's lesson shows a picture. */
  async function linked() {
    const author = await signup(ctx.app);
    const learner = await addUser(ctx.app, author, "student");
    const B = await course(author, "Quelle");
    const bm = await module(author, B.id, "Grundlagen");
    const pic = await picture(author, B.id);
    const b1 = await reading(author, bm.id, `![Ein Becken](${pic.url})`);
    expect((await publish(author, B.id)).statusCode).toBeLessThan(300);
    await sql()`update courses set access = 'restricted' where id = ${B.id}`;
    const A = await course(author, "Hauptkurs");
    const am = await module(author, A.id, "Start");
    await reading(author, am.id, "Start");
    const made = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: am.id,
      ways: [{ title: "Mehr dazu", linkedCourseId: B.id }],
    });
    expect(made.statusCode, made.body).toBe(201);
    expect((await publish(author, A.id)).statusCode).toBeLessThan(300);
    const way = (await detail(author, A.id)).branchPoints![0]!.ways[0]!;
    return { author, learner, A, B, b1, pic, way };
  }

  it("show to whoever may learn in the linking course, from the frozen version, and to nobody else", async () => {
    const { author, learner, A, B, b1, pic, way } = await linked();
    // B itself is closed to the learner; A shows B's lesson with its picture.
    expect((await call(learner, "GET", `/v1/courses/${B.id}`)).statusCode).toBe(404);
    expect(await served(learner, pic.url)).toBe(200);
    // B's live lesson drops the picture: the frozen version still shows it.
    await ctx.app.inject({
      method: "PATCH",
      url: `/v1/learning-objects/${b1.id}`,
      headers: bearer(author.token),
      payload: { content: { body: "Ohne Bild" } },
    });
    expect(await served(learner, pic.url)).toBe(200);
    // A learner of another organisation, or one A isn't open to: nothing.
    const other = await signup(ctx.app);
    expect(await served(other, pic.url)).toBe(404);
    await sql()`update courses set access = 'restricted' where id = ${A.id}`;
    expect(await served(learner, pic.url)).toBe(404);
    await sql()`update courses set access = 'organisation' where id = ${A.id}`;
    expect(await served(learner, pic.url)).toBe(200);
    // A class that has the way switched off: its members don't see the picture either.
    await call(author, "PATCH", `/v1/courses/${A.id}/settings`, { access: "restricted" });
    const k = (await call(author, "POST", "/v1/classes", { name: "Klasse" })).json().class as { id: string };
    await call(author, "POST", `/v1/classes/${k.id}/members`, { userIds: [learner.user.id] });
    await call(author, "POST", `/v1/courses/${A.id}/assign`, { classId: k.id });
    expect(await served(learner, pic.url)).toBe(200);
    const off = await call(author, "PUT", `/v1/classes/${k.id}/courses/${A.id}/branches`, {
      moduleId: way.id,
      enabled: false,
    });
    expect(off.statusCode, off.body).toBeLessThan(300);
    expect(await served(learner, pic.url)).toBe(404);
    await call(author, "PUT", `/v1/classes/${k.id}/courses/${A.id}/branches`, { moduleId: way.id, enabled: true });
    expect(await served(learner, pic.url)).toBe(200);
    // The link goes: so does the picture; back again, it shows.
    const [link] = await sql()<{ v: string }[]>`select linked_version_id as v from course_modules where id = ${way.id}`;
    await sql()`update course_modules set linked_course_id = null, linked_version_id = null where id = ${way.id}`;
    expect(await served(learner, pic.url)).toBe(404);
    await sql()`update course_modules set linked_course_id = ${B.id}, linked_version_id = ${link!.v} where id = ${way.id}`;
    expect(await served(learner, pic.url)).toBe(200);
    // The lesson is gone from B: the frozen version doesn't show it any more.
    await sql()`delete from learning_objects where id = ${b1.id}`;
    expect(await served(learner, pic.url)).toBe(404);
  });
});
