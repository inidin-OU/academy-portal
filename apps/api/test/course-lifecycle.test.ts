import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseRemoval, CourseSummary, TrashItemView } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { listed } from "../src/modules/commerce/catalogue.js";
import { sweepTrash } from "../src/trash/trash.js";
import { reconcile } from "../src/modules/teams/records.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * A course's way out (ADR 0566, migration 0559): deactivate (a pause), archive, delete (trash, then for good). Who may
 * do it, what each state means for learners and new people, what stops archiving and deleting, the trash, and what
 * stays after the course is deleted for good: records with its title, no files in the store.
 */
let ctx: TestContext;
const IP = "198.51.100.91";
const sql = () => ctx.services.sql;
const store = () => ctx.services.store;
const call = (u: AuthResponse, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, remoteAddress: IP, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const act = (u: AuthResponse, courseId: string, action: string) => call(u, "POST", `/v1/courses/${courseId}/${action}`);
const removal = async (u: AuthResponse, courseId: string) =>
  (await call(u, "GET", `/v1/courses/${courseId}/removal`)).json<{ removal: CourseRemoval }>().removal;
const studio = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/courses")).json<{ courses: CourseSummary[] }>().courses.map((c) => c.id);
const archive = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/courses/archived")).json<{ courses: CourseSummary[] }>().courses.map((c) => c.id);
const opens = async (u: AuthResponse, courseId: string) => (await call(u, "GET", `/v1/courses/${courseId}`)).statusCode;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx?.close();
});

/** An organisation with a trainer, two learners and a published course of two lessons the first learner started. */
async function setting() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const trainer = await addUser(ctx.app, owner, "trainer", IP);
  const started = await addUser(ctx.app, owner, "student", IP);
  const fresh = await addUser(ctx.app, owner, "student", IP);
  const course = (await call(trainer, "POST", "/v1/courses", { title: "Brandschutz", summary: "Grundlagen" })).json()
    .course as CourseSummary;
  const module = (await call(trainer, "POST", `/v1/courses/${course.id}/modules`, { title: "Teil 1" })).json().module;
  const lessons: string[] = [];
  for (const title of ["Feuerlöscher", "Fluchtwege"])
    lessons.push(
      (
        await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
          type: "reading",
          title,
          content: { body: `${title} lesen` },
        })
      ).json().learningObject.id,
    );
  expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBe(200);
  expect(
    (
      await ctx.app.inject({
        method: "PUT",
        url: `/v1/learning-objects/${lessons[0]}/progress`,
        remoteAddress: IP,
        headers: bearer(started.token),
        payload: { completed: true },
      })
    ).statusCode,
  ).toBe(200);
  return { owner, tenantId, trainer, started, fresh, course, lessons };
}

describe("who may change a course's state (the owner's decision of 04.12.2026)", () => {
  it("lets a trainer change their own course, not another trainer's; an administrator every course; nobody another organisation's", async () => {
    const { owner, trainer, started, course } = await setting();
    const colleague = await addUser(ctx.app, owner, "trainer", IP);
    const admin = await addUser(ctx.app, owner, "org_admin", IP);
    const other = await signup(ctx.app);
    const otherTrainer = await addUser(ctx.app, other, "trainer", IP);
    const otherAdmin = await addUser(ctx.app, other, "org_admin", IP);
    for (const action of ["deactivate", "archive"]) {
      expect((await act(started, course.id, action)).statusCode).toBe(403);
      // Someone else's course: a trainer who may edit it may not remove it.
      const refused = await act(colleague, course.id, action);
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error).toBe("not_your_course");
      expect((await act(otherTrainer, course.id, action)).statusCode).toBe(404);
      expect((await act(otherAdmin, course.id, action)).statusCode).toBe(404);
    }
    expect((await call(colleague, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(403);
    expect((await call(colleague, "GET", `/v1/courses/${course.id}/removal`)).statusCode).toBe(403);
    expect((await call(otherAdmin, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(404);
    expect((await call(otherTrainer, "GET", `/v1/courses/${course.id}/removal`)).statusCode).toBe(404);

    // Its author: yes.
    expect((await act(trainer, course.id, "deactivate")).statusCode).toBe(200);
    // An administrator of the organisation, who doesn't teach: yes, for every course.
    expect((await act(admin, course.id, "reactivate")).statusCode).toBe(200);
    expect((await act(admin, course.id, "archive")).statusCode).toBe(200);
    expect((await act(admin, course.id, "unarchive")).statusCode).toBe(200);
    expect((await call(admin, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
  });

  it("lists to each person the courses they may change", async () => {
    const { owner, trainer, course } = await setting();
    const colleague = await addUser(ctx.app, owner, "trainer", IP);
    const admin = await addUser(ctx.app, owner, "org_admin", IP);
    const theirs = (await call(colleague, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "" })).json().course;
    const removable = async (u: AuthResponse) =>
      (await call(u, "GET", "/v1/courses/removable")).json<{ courses: CourseSummary[] }>().courses.map((c) => c.id);
    expect(await removable(trainer)).toEqual([course.id]);
    expect(await removable(colleague)).toEqual([theirs.id]);
    expect((await removable(admin)).sort()).toEqual([course.id, theirs.id].sort());
    expect((await act(trainer, course.id, "archive")).statusCode).toBe(200);
    expect(await archive(trainer)).toEqual([course.id]);
    expect(await archive(colleague)).toEqual([]);
    expect(await archive(admin)).toEqual([course.id]);
  });

  it("keeps a person's own course made on request to that person and the administrators", async () => {
    const { owner, trainer, course } = await setting();
    const colleague = await addUser(ctx.app, owner, "trainer", IP);
    await sql()`update courses set owner_user_id = ${colleague.user.id} where id = ${course.id}`;
    expect((await act(trainer, course.id, "deactivate")).statusCode).toBe(404);
    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(404);
    expect((await act(colleague, course.id, "deactivate")).statusCode).toBe(200);
  });
});

describe("deactivating", () => {
  it("is a pause: out of the catalogue, nobody new gets in, those already in it keep learning", async () => {
    const { tenantId, trainer, started, fresh, course } = await setting();
    await sql()`update courses set listed_publicly = true where id = ${course.id}`;
    const inCatalogue = () => withTenant(sql(), { tenantId }, async (tx) => (await listed(tx, course.id)).length > 0);
    expect(await inCatalogue()).toBe(true);

    const paused = (await act(trainer, course.id, "deactivate")).json<{ course: CourseSummary }>().course;
    expect(paused.deactivatedAt).not.toBeNull();
    expect(await inCatalogue()).toBe(false);
    expect(await opens(started, course.id)).toBe(200);
    expect(await opens(fresh, course.id)).toBe(404);
    const assign = await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [fresh.user.id] });
    expect(assign.statusCode).toBe(409);
    expect(assign.json().error).toBe("course_deactivated");
    // Still in the studio's main list, marked.
    expect(await studio(trainer)).toContain(course.id);

    expect((await act(trainer, course.id, "reactivate")).json().course.deactivatedAt).toBeNull();
    expect(await inCatalogue()).toBe(true);
    expect(await opens(fresh, course.id)).toBe(200);
  });

  it("keeps someone enrolled before the pause in, and refuses a draft", async () => {
    const { trainer, fresh, course } = await setting();
    expect(
      (await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [fresh.user.id] })).statusCode,
    ).toBe(200);
    await sql()`update courses set access = 'restricted' where id = ${course.id}`;
    expect((await act(trainer, course.id, "deactivate")).statusCode).toBe(200);
    expect(await opens(fresh, course.id)).toBe(200);

    const draft = (await call(trainer, "POST", "/v1/courses", { title: "Entwurf", summary: "" })).json().course;
    const refused = await act(trainer, draft.id, "deactivate");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("not_published");
  });
});

describe("a paused course in a required training", () => {
  it("opens rounds for members from before the pause, not for those who joined after it", async () => {
    const { tenantId, trainer, fresh, course } = await setting();
    const [team] = await sql()<
      { id: string }[]
    >`insert into teams (tenant_id, name) values (${tenantId}, 'Halle') returning id`;
    await sql()`insert into training_requirements (tenant_id, team_id, course_id, kind) values (${tenantId}, ${team!.id}, ${course.id}, 'mandatory')`;
    await sql()`insert into team_members (tenant_id, team_id, user_id, source, added_at) values (${tenantId}, ${team!.id}, ${trainer.user.id}, 'manual', now() - interval '1 day')`;
    expect((await act(trainer, course.id, "deactivate")).statusCode).toBe(200);
    await sql()`insert into team_members (tenant_id, team_id, user_id, source, added_at) values (${tenantId}, ${team!.id}, ${fresh.user.id}, 'manual', now())`;
    await withTenant(sql(), { tenantId }, (tx) => reconcile(tx, tenantId, { teamId: team!.id }));
    const rounds = await sql()<{ userId: string }[]>`
      select r.user_id from training_records r join training_requirements q on q.id = r.requirement_id where q.team_id = ${team!.id}`;
    expect(rounds.map((r) => r.userId)).toEqual([trainer.user.id]);
    expect(await opens(fresh, course.id)).toBe(404);
  });
});

describe("archiving", () => {
  it("moves the course to the archive, closed to learners, and back as it was", async () => {
    const { trainer, started, course } = await setting();
    expect((await act(trainer, course.id, "deactivate")).statusCode).toBe(200);
    const archived = (await act(trainer, course.id, "archive")).json<{ course: CourseSummary }>().course;
    expect(archived.status).toBe("archived");
    expect(await studio(trainer)).not.toContain(course.id);
    expect(await archive(trainer)).toContain(course.id);
    expect(await opens(started, course.id)).toBe(404);
    expect((await act(trainer, course.id, "archive")).statusCode).toBe(409);

    const back = (await act(trainer, course.id, "unarchive")).json<{ course: CourseSummary }>().course;
    expect(back.status).toBe("published");
    expect(back.deactivatedAt).not.toBeNull();
    expect(await archive(trainer)).not.toContain(course.id);
    expect((await act(trainer, course.id, "unarchive")).json().error).toBe("not_archived");
  });

  it("refuses while a required training asks for the course, and never restores what moderation removed", async () => {
    const { tenantId, trainer, course } = await setting();
    const [team] = await sql()<
      { id: string }[]
    >`insert into teams (tenant_id, name) values (${tenantId}, 'Lager') returning id`;
    const [req] = await sql()<{ id: string }[]>`
      insert into training_requirements (tenant_id, team_id, course_id, kind) values (${tenantId}, ${team!.id}, ${course.id}, 'mandatory') returning id`;
    const shown = await removal(trainer, course.id);
    expect(shown.blockers).toEqual([{ kind: "training", names: ["Lager"], deleteOnly: false }]);
    const refused = await act(trainer, course.id, "archive");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("course_in_use");
    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(409);

    await sql()`update training_requirements set archived_at = now() where id = ${req!.id}`;
    expect((await act(trainer, course.id, "archive")).statusCode).toBe(200);
    await sql()`update courses set archive_reason = 'moderation' where id = ${course.id}`;
    const kept = await act(trainer, course.id, "unarchive");
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error).toBe("archived_by_moderation");
    expect((await removal(trainer, course.id)).restorable).toBe(false);
  });
});

describe("deleting", () => {
  it("goes to the trash, comes back, and is deleted for good: records stay with the title, no files stay", async () => {
    const { tenantId, trainer, started, course, lessons } = await setting();
    // Records: a completed round of a required training (ended), its badge, and a paid purchase.
    const [team] = await sql()<
      { id: string }[]
    >`insert into teams (tenant_id, name) values (${tenantId}, 'Werk') returning id`;
    const [req] = await sql()<{ id: string }[]>`
      insert into training_requirements (tenant_id, team_id, course_id, kind, archived_at)
      values (${tenantId}, ${team!.id}, ${course.id}, 'mandatory', now()) returning id`;
    const [round] = await sql()<{ id: string }[]>`
      insert into training_records (tenant_id, requirement_id, user_id, due_at, status, completed_at)
      values (${tenantId}, ${req!.id}, ${started.user.id}, now(), 'completed', now()) returning id`;
    await sql()`insert into badges (tenant_id, user_id, course_id, credential, jwt, training_record_id)
      values (${tenantId}, ${started.user.id}, ${course.id}, '{}'::jsonb, 'x', ${round!.id})`;
    const [order] = await sql()<{ id: string }[]>`
      insert into orders (tenant_id, course_id, user_id, amount_cents, currency, status, paid_at)
      values (${tenantId}, ${course.id}, ${started.user.id}, 4900, 'eur', 'paid', now()) returning id`;
    // Files: a cover, a handout, a lesson picture.
    const keys = [
      `covers/${tenantId}/${course.id}/c.jpg`,
      `course-files/${tenantId}/${course.id}/f1`,
      `lesson-pictures/${tenantId}/${course.id}/p.webp`,
    ];
    for (const key of keys) await store().put(key, Buffer.from("x"));
    await sql()`insert into course_files (tenant_id, course_id, name, size_bytes, storage_key)
      values (${tenantId}, ${course.id}, 'Plan.pdf', 1, ${keys[1]!})`;
    // An episode of its audio version that only this course uses.
    const hash = "a".repeat(64);
    const audioKey = `course-audio/${tenantId}/${hash}.mp3`;
    await store().put(audioKey, Buffer.from("x"));
    const [episode] = await sql()<{ id: string }[]>`
      insert into audio_episodes (tenant_id, key, style, language, script, store_key)
      values (${tenantId}, ${hash}, 'read', 'de', '{}'::jsonb, ${audioKey}) returning id`;
    await sql()`insert into course_audio_items (course_id, style, position, episode_id, title)
      values (${course.id}, 'read', 0, ${episode!.id}, 'Feuerlöscher')`;
    keys.push(audioKey);

    const shown = await removal(trainer, course.id);
    expect(shown.blockers).toEqual([]);
    expect(shown.goes).toMatchObject({ lessons: 2, files: 1, learners: 1 });
    expect(shown.stays).toEqual({ trainingRecords: 1, badges: 1, orders: 1 });

    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    expect(await opens(trainer, course.id)).toBe(404);
    expect(await opens(started, course.id)).toBe(404);
    expect(await studio(trainer)).not.toContain(course.id);
    // While it is in the trash, the certificate names it by the title kept beside the record.
    expect((await call(started, "GET", `/v1/certificates/${round!.id}`)).json().certificate.course.title).toBe(
      "Brandschutz",
    );
    const trash = (await call(trainer, "GET", "/v1/me/trash")).json<{ items: TrashItemView[] }>().items;
    const entry = trash.find((i) => i.kind === "course" && i.title === "Brandschutz");
    expect(entry).toBeDefined();

    // Restored: as it was, with the learner's progress.
    expect((await call(trainer, "POST", `/v1/trash/${entry!.id}/restore`)).statusCode).toBe(200);
    expect(await opens(started, course.id)).toBe(200);

    // Deleted again, and its time in the trash is over: the sweep deletes it for good.
    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(204);
    await sql()`update trash_items set purge_after = now() - interval '1 minute' where item_id = ${course.id}`;
    const failures: unknown[] = [];
    await sweepTrash({ sql: sql(), store: store(), log: { error: (obj) => failures.push(obj) } });
    expect(failures.map((f) => String((f as { err?: unknown }).err))).toEqual([]);
    expect(await sql()`select 1 from courses where id = ${course.id}`).toHaveLength(0);
    expect(await sql()`select 1 from learning_objects where id in ${sql()(lessons)}`).toHaveLength(0);
    expect(await sql()`select 1 from course_enrollments where course_id = ${course.id}`).toHaveLength(0);
    expect(await sql()`select 1 from trash_items where item_id = ${course.id}`).toHaveLength(0);
    expect(await sql()`select 1 from audio_episodes where id = ${episode!.id}`).toHaveLength(0);
    for (const key of keys) expect(await store().size(key)).toBeNull();

    const [kept] = await sql()<{ courseTitle: string | null; archivedAt: Date | null }[]>`
      select course_title, archived_at from training_requirements where id = ${req!.id}`;
    expect(kept).toMatchObject({ courseTitle: "Brandschutz" });
    expect((await sql()`select 1 from training_records where id = ${round!.id}`).length).toBe(1);
    expect(
      (
        await sql()<{ courseTitle: string }[]>`select course_title from badges where training_record_id = ${round!.id}`
      )[0]?.courseTitle,
    ).toBe("Brandschutz");
    expect(
      (
        await sql()<
          { courseTitle: string; courseId: string | null }[]
        >`select course_title, course_id from orders where id = ${order!.id}`
      )[0],
    ).toEqual({ courseTitle: "Brandschutz", courseId: null });
    // The certificate still shows, with the title.
    const certificate = await call(started, "GET", `/v1/certificates/${round!.id}`);
    expect(certificate.statusCode).toBe(200);
    expect(certificate.json().certificate.course).toEqual({ id: null, title: "Brandschutz" });
  });

  it("refuses while another course shows it as a way or an offer sells it", async () => {
    const { tenantId, trainer, course } = await setting();
    const [offer] = await sql()<{ id: string }[]>`
      insert into course_offers (tenant_id, snapshot, status) values (${tenantId}, ${sql().json({ title: "Paket" })}, 'published') returning id`;
    await sql()`insert into course_offer_courses (tenant_id, offer_id, course_id) values (${tenantId}, ${offer!.id}, ${course.id})`;
    const refused = await call(trainer, "DELETE", `/v1/courses/${course.id}`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().blockers).toEqual([{ kind: "offer", names: ["Paket"], deleteOnly: false }]);
    await sql()`delete from course_offer_courses where offer_id = ${offer!.id}`;
    await sql()`delete from course_offers where id = ${offer!.id}`;

    // A live session of the course would be open to every member without it.
    const [session] = await sql()<{ id: string }[]>`
      insert into live_sessions (tenant_id, course_id, title, scheduled_start, host_id)
      values (${tenantId}, ${course.id}, 'Übung', now(), ${trainer.user.id}) returning id`;
    const live = await call(trainer, "DELETE", `/v1/courses/${course.id}`);
    expect(live.json().blockers).toEqual([{ kind: "live", names: ["Übung"], deleteOnly: true }]);
    // Archiving doesn't touch it.
    expect((await act(trainer, course.id, "archive")).statusCode).toBe(200);
    await sql()`delete from live_sessions where id = ${session!.id}`;
  });

  it("never reaches a course an account ordered for itself", async () => {
    const { trainer, course } = await setting();
    const [account] = await sql()<{ id: string }[]>`select account_id as id from users where id = ${trainer.user.id}`;
    await sql()`update courses set owner_account_id = ${account!.id} where id = ${course.id}`;
    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}`)).statusCode).toBe(404);
    expect((await act(trainer, course.id, "archive")).statusCode).toBe(404);
  });
});
