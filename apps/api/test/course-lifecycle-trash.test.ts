// A course in the trash follows the course's rights (ADR 0566), and a lesson deleted for good takes its hand-ins along.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseSummary, TrashItemView } from "@academy/contracts";
import { sweepTrash } from "../src/trash/trash.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * The owner's rule of 04.12.2026 reaches the trash too: a course one trainer deleted is restored or deleted for good
 * only by that trainer (its author) or the organisation's administrators, never by another trainer, and never with an
 * agent's access token. The entry names the course's author as its owner, also when an administrator deleted it. A
 * lesson or section deleted for good takes the files learners handed in for it out of the store.
 */
let ctx: TestContext;
const IP = "198.51.100.93";
const sql = () => ctx.services.sql;
const store = () => ctx.services.store;
const call = (token: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, remoteAddress: IP, headers: bearer(token), ...(payload ? { payload } : {}) });
const mine = async (u: AuthResponse) =>
  (await call(u.token, "GET", "/v1/me/trash")).json<{ items: TrashItemView[] }>().items.map((i) => i.id);
const entryOf = async (courseId: string) =>
  (
    await sql()<{ id: string; ownerUserId: string | null; deletedBy: string | null }[]>`
      select id, owner_user_id, deleted_by from trash_items where item_id = ${courseId}`
  )[0]!;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx?.close();
});

/** An organisation with an administrator, two trainers and a published course of the first trainer. */
async function setting() {
  const owner = await signup(ctx.app);
  const admin = await addUser(ctx.app, owner, "org_admin", IP);
  const author = await addUser(ctx.app, owner, "trainer", IP);
  const colleague = await addUser(ctx.app, owner, "trainer", IP);
  const course = (await call(author.token, "POST", "/v1/courses", { title: "Arbeitsschutz", summary: "" })).json()
    .course as CourseSummary;
  const module = (await call(author.token, "POST", `/v1/courses/${course.id}/modules`, { title: "Teil 1" })).json()
    .module;
  const lesson = (
    await call(author.token, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Gefahren",
      content: { body: "lesen" },
    })
  ).json().learningObject;
  expect((await call(author.token, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBe(200);
  return { owner, admin, author, colleague, course, module, lesson };
}

describe("a course in the trash", () => {
  it("is restored or deleted for good only by its author or an administrator", async () => {
    const { admin, author, colleague, course } = await setting();
    expect((await call(author.token, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    const entry = await entryOf(course.id);
    expect(entry).toMatchObject({ ownerUserId: author.user.id, deletedBy: author.user.id });

    // Another trainer neither sees it nor reaches it.
    expect(await mine(colleague)).not.toContain(entry.id);
    expect((await call(colleague.token, "POST", `/v1/trash/${entry.id}/restore`)).statusCode).toBe(404);
    expect((await call(colleague.token, "DELETE", `/v1/trash/${entry.id}`)).statusCode).toBe(404);
    // An agent's access token, not even the author's, never reaches the trash.
    const secret = (await call(author.token, "POST", "/v1/me/tokens", { name: "Agent" })).json().secret as string;
    expect((await call(secret, "POST", `/v1/trash/${entry.id}/restore`)).statusCode).toBe(403);
    expect((await call(secret, "DELETE", `/v1/trash/${entry.id}`)).statusCode).toBe(403);

    // Its author restores it; the administrator too.
    expect(await mine(author)).toContain(entry.id);
    expect((await call(author.token, "POST", `/v1/trash/${entry.id}/restore`)).statusCode).toBe(200);
    expect((await call(author.token, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    const again = await entryOf(course.id);
    const organisation = (await call(admin.token, "GET", "/v1/admin/trash")).json<{ items: TrashItemView[] }>().items;
    expect(organisation.map((i) => i.id)).toContain(again.id);
    expect((await call(admin.token, "POST", `/v1/trash/${again.id}/restore`)).statusCode).toBe(200);

    // An administrator deletes it: the entry still names its author, who may restore it or delete it for good.
    expect((await call(admin.token, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    const byAdmin = await entryOf(course.id);
    expect(byAdmin).toMatchObject({ ownerUserId: author.user.id, deletedBy: admin.user.id });
    expect((await call(colleague.token, "DELETE", `/v1/trash/${byAdmin.id}`)).statusCode).toBe(404);
    expect((await call(author.token, "DELETE", `/v1/trash/${byAdmin.id}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from courses where id = ${course.id}`).toHaveLength(0);
  });

  it("is deleted for good at once by an administrator", async () => {
    const { admin, author, course } = await setting();
    expect((await call(author.token, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    const entry = await entryOf(course.id);
    expect((await call(admin.token, "DELETE", `/v1/trash/${entry.id}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from courses where id = ${course.id}`).toHaveLength(0);
  });
});

describe("a lesson deleted for good", () => {
  it("takes the files learners handed in for it out of the store", async () => {
    const { owner, author, lesson } = await setting();
    const learner = await addUser(ctx.app, owner, "student", IP);
    const tenantId = owner.user.tenantId;
    const folder = `assignments/${tenantId}/${learner.user.id}/${lesson.id}`;
    const key = `${folder}/2b1c5f3e-9d0a-4c1e-8f7b-2a6d4e9c1b30`;
    const kept = `assignments/${tenantId}/${learner.user.id}/0f3a1b2c-4d5e-4f60-8a7b-9c0d1e2f3a4b/x`;
    await store().put(key, Buffer.from("x"));
    await store().put(kept, Buffer.from("x"));
    await sql()`insert into assignment_submissions (tenant_id, learning_object_id, user_id, attempt, file_name, file_key)
      values (${tenantId}, ${lesson.id}, ${learner.user.id}, 1, 'Antwort.pdf', ${key})`;

    expect((await call(author.token, "DELETE", `/v1/learning-objects/${lesson.id}`)).statusCode).toBe(204);
    await sql()`update trash_items set purge_after = now() - interval '1 minute' where item_id = ${lesson.id}`;
    const failures: unknown[] = [];
    await sweepTrash({ sql: sql(), store: store(), log: { error: (obj) => failures.push(obj) } });
    expect(failures).toEqual([]);
    expect(await sql()`select 1 from learning_objects where id = ${lesson.id}`).toHaveLength(0);
    expect(await store().size(key)).toBeNull();
    // Another lesson's hand-in of the same person stays.
    expect(await store().size(kept)).not.toBeNull();
    await store().deletePrefix(`assignments/${tenantId}/${learner.user.id}`);
  });
});
