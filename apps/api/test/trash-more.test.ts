import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, Booking, CreatedAccessToken, TrashItemView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { sweepTrash } from "../src/trash/trash.js";
import {
  addUser,
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/**
 * The trash takes more content (ADR 0326): lessons and sections (learners' progress kept, the
 * numbering closed and reopened), course handouts, group documents, mentoring files and library
 * items, live session files, translated documents, lab projects, Git repositories and Creative
 * Space drafts. Each: deleted → hidden → restored → deleted for good; erasure takes it along.
 */
let ctx: TestContext;
const IP = "198.51.100.72";
const root = mkdtempSync(join(tmpdir(), "academy-trash-git-"));
const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, remoteAddress: IP, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const mine = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/trash")).json<{ items: TrashItemView[] }>().items;
const organisation = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/trash")).json<{ items: TrashItemView[] }>().items;
const age = (itemId: string, days: number) => sql()`
  update trash_items set deleted_at = deleted_at - make_interval(days => ${days}), purge_after = purge_after - make_interval(days => ${days}) where item_id = ${itemId}`;
const sweep = () => sweepTrash({ sql: sql(), store: ctx.services.store });
const entryOf = async (u: AuthResponse, itemId: string) => {
  const [row] = await sql()<{ id: string }[]>`select id from trash_items where item_id = ${itemId}`;
  expect(row, `no trash entry for ${itemId}`).toBeDefined();
  return (await mine(u)).find((i) => i.id === row!.id);
};
const restore = (u: AuthResponse, entry: string) => call(u, "POST", `/v1/trash/${entry}/restore`);
const entryId = async (itemId: string) =>
  (await sql()<{ id: string }[]>`select id from trash_items where item_id = ${itemId}`)[0]!.id;

beforeAll(async () => {
  const config = loadConfig();
  ctx = await createTestApp({ git: { ...config.git, server: "local", root } });
}, 60_000);
afterAll(async () => {
  await ctx?.close();
  rmSync(root, { recursive: true, force: true });
});

async function course(trainer: AuthResponse) {
  const c = (await call(trainer, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Grundlagen" })).json().course;
  const m1 = (await call(trainer, "POST", `/v1/courses/${c.id}/modules`, { title: "Teil 1" })).json().module;
  const m2 = (await call(trainer, "POST", `/v1/courses/${c.id}/modules`, { title: "Teil 2" })).json().module;
  const lo = async (moduleId: string, title: string) =>
    (
      await call(trainer, "POST", `/v1/modules/${moduleId}/learning-objects`, {
        type: "reading",
        title,
        content: { body: `${title} lesen` },
      })
    ).json().learningObject;
  const a = await lo(m1.id, "Notruf");
  const b = await lo(m1.id, "Seitenlage");
  const d = await lo(m1.id, "Wiederbelebung");
  const e = await lo(m2.id, "Verbände");
  expect((await call(trainer, "POST", `/v1/courses/${c.id}/publish`, {})).statusCode).toBe(200);
  return { c, m1, m2, a, b, d, e };
}
const outline = async (u: AuthResponse, courseId: string) =>
  (
    (await call(u, "GET", `/v1/courses/${courseId}`)).json().course.modules as {
      title: string;
      position: number;
      learningObjects: { title: string; position: number }[];
    }[]
  ).map((m) => `${m.position}:${m.title}[${m.learningObjects.map((l) => `${l.position}:${l.title}`).join(",")}]`);
const completedAt = (tenantId: string, courseId: string, userId: string) =>
  withTenant(
    sql(),
    { tenantId },
    async (tx) => (await tx<{ at: Date | null }[]>`select course_completed_at(${courseId}, ${userId}) as at`)[0]!.at,
  );

describe("lessons and sections in the trash", () => {
  it("takes a lesson out of the outline, the learner's view, progress and completion, and puts it back at its place", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const learner = await addUser(ctx.app, owner, "student", IP);
    const { c, m1, m2, a, b, d, e } = await course(trainer);
    await call(owner, "PATCH", `/v1/courses/${c.id}/settings`, { access: "organisation" });
    for (const lo of [a, b, e])
      expect(
        (await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true })).statusCode,
      ).toBe(200);
    const progress = async () => (await call(learner, "GET", `/v1/courses/${c.id}/progress`)).json().progress;
    expect((await progress()).percentComplete).toBe(75);
    expect(await completedAt(tenantId, c.id, learner.user.id)).toBeNull();

    // The one lesson the learner hasn't done goes to the trash: the course counts as done without it.
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${d.id}`)).statusCode).toBe(204);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 1[1:Notruf,2:Seitenlage]", "2:Teil 2[1:Verbände]"]);
    expect(await outline(learner, c.id)).toEqual(["1:Teil 1[1:Notruf,2:Seitenlage]", "2:Teil 2[1:Verbände]"]);
    expect((await call(learner, "PUT", `/v1/learning-objects/${d.id}/progress`, { completed: true })).statusCode).toBe(
      404,
    );
    expect((await progress()).percentComplete).toBe(100);
    expect(await completedAt(tenantId, c.id, learner.user.id)).not.toBeNull();
    // A new lesson takes the free number; the one in the trash keeps its own.
    const f = (
      await call(trainer, "POST", `/v1/modules/${m1.id}/learning-objects`, {
        type: "reading",
        title: "Schock",
        content: { body: "x" },
      })
    ).json().learningObject;
    expect(f.position).toBe(3);

    // A lesson they completed goes too: their progress row stays.
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${b.id}`)).statusCode).toBe(204);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 1[1:Notruf,2:Schock]", "2:Teil 2[1:Verbände]"]);
    expect(
      await sql()`select 1 from lo_progress where learning_object_id = ${b.id} and user_id = ${learner.user.id} and status = 'completed'`,
    ).toHaveLength(1);
    const lesson = await entryOf(trainer, b.id);
    expect(lesson).toMatchObject({
      kind: "learning_object",
      title: "Seitenlage · Erste Hilfe",
      scope: "organisation",
      deletedByMe: true,
    });
    expect((await organisation(owner)).map((i) => i.kind).sort()).toEqual(["learning_object", "learning_object"]);
    // A learner can't restore it.
    expect((await restore(learner, lesson!.id)).statusCode).toBe(404);

    // Restored: back at number 2, with the learner's progress as it was.
    expect((await restore(trainer, lesson!.id)).statusCode).toBe(200);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 1[1:Notruf,2:Seitenlage,3:Schock]", "2:Teil 2[1:Verbände]"]);
    expect((await progress()).completedLearningObjectIds).toEqual([a.id, b.id, e.id]);
    // The other lesson, restored after a new one took its place, comes back at its number too.
    expect((await restore(owner, await entryId(d.id))).statusCode).toBe(200);
    expect(await outline(trainer, c.id)).toEqual([
      "1:Teil 1[1:Notruf,2:Seitenlage,3:Wiederbelebung,4:Schock]",
      "2:Teil 2[1:Verbände]",
    ]);
    // The completion found while it was away is no longer: the course has it again.
    expect(await completedAt(tenantId, c.id, learner.user.id)).toBeNull();
    expect((await progress()).nextLearningObjectId).toBe(d.id);

    // For good: the row and the learner's progress on it go.
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${b.id}`)).statusCode).toBe(204);
    await age(b.id, 61);
    await sweep();
    expect(await sql()`select 1 from learning_objects where id = ${b.id}`).toHaveLength(0);
    expect(await sql()`select 1 from lo_progress where learning_object_id = ${b.id}`).toHaveLength(0);
    expect(await outline(trainer, c.id)).toEqual([
      "1:Teil 1[1:Notruf,2:Wiederbelebung,3:Schock]",
      "2:Teil 2[1:Verbände]",
    ]);
    void m2;
  });

  it("takes a section with its lessons along; a lesson deleted before stays in the trash", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const { c, m1, m2, a, b, e } = await course(trainer);
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${b.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "DELETE", `/v1/modules/${m1.id}`)).statusCode).toBe(204);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 2[1:Verbände]"]);
    const [marked] = await sql()<
      { n: number }[]
    >`select count(*)::int as n from learning_objects where module_id = ${m1.id} and trashed_at is not null`;
    expect(marked!.n).toBe(3);
    const items = await mine(trainer);
    expect(items.map((i) => i.kind).sort()).toEqual(["course_module", "learning_object"]);
    // The lesson can't come back alone while its section is in the trash.
    const lone = await restore(trainer, await entryId(b.id));
    expect(lone.statusCode).toBe(409);
    expect(lone.json().error).toBe("trash_section_first");
    expect((await restore(trainer, await entryId(m1.id))).statusCode).toBe(200);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 1[1:Notruf,2:Wiederbelebung]", "2:Teil 2[1:Verbände]"]);
    expect((await restore(trainer, await entryId(b.id))).statusCode).toBe(200);
    expect(await outline(trainer, c.id)).toEqual([
      "1:Teil 1[1:Notruf,2:Seitenlage,3:Wiederbelebung]",
      "2:Teil 2[1:Verbände]",
    ]);

    // A section deleted for good takes its lessons and their entries along.
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${a.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "DELETE", `/v1/modules/${m1.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "DELETE", `/v1/trash/${await entryId(m1.id)}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from course_modules where id = ${m1.id}`).toHaveLength(0);
    expect(await sql()`select 1 from trash_items where item_id = ${a.id}`).toHaveLength(0);
    expect(await outline(trainer, c.id)).toEqual(["1:Teil 2[1:Verbände]"]);
    void m2;
    void e;
  });
});

describe("files and documents of an organisation", () => {
  it("keeps a course handout in the store until it is deleted for good", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const c = (await call(trainer, "POST", "/v1/courses", { title: "Handouts", summary: "x" })).json().course;
    const up = await ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${c.id}/files`,
      remoteAddress: IP,
      headers: { ...bearer(trainer.token), "content-type": "application/octet-stream", "x-file-name": "plan.txt" },
      payload: Buffer.from("Ablauf"),
    });
    expect(up.statusCode, up.body).toBe(201);
    const file = up.json().file;
    const storageKey = (
      await sql()<{ storageKey: string }[]>`select storage_key from course_files where id = ${file.id}`
    )[0]!.storageKey;
    expect((await call(trainer, "DELETE", `/v1/courses/${c.id}/files/${file.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", `/v1/courses/${c.id}/files`)).json().files).toEqual([]);
    // The download link handed out before stops working.
    expect((await ctx.app.inject({ method: "GET", url: file.url, headers: bearer(trainer.token) })).statusCode).toBe(
      404,
    );
    expect(await ctx.services.store.get(storageKey)).not.toBeNull();
    const entry = await entryOf(trainer, file.id);
    expect(entry).toMatchObject({ kind: "course_file", title: "plan.txt" });
    expect((await restore(trainer, entry!.id)).statusCode).toBe(200);
    expect(
      (await call(trainer, "GET", `/v1/courses/${c.id}/files`)).json().files.map((f: { id: string }) => f.id),
    ).toEqual([file.id]);
    await call(trainer, "DELETE", `/v1/courses/${c.id}/files/${file.id}`);
    expect((await call(owner, "DELETE", `/v1/trash/${await entryId(file.id)}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from course_files where id = ${file.id}`).toHaveLength(0);
    expect(await ctx.services.store.get(storageKey)).toBeNull();
  });

  it("puts a group's document in the trash: its editor restores it, the administrators too", async () => {
    const owner = await signup(ctx.app);
    const editor = await addUser(ctx.app, owner, "student", IP);
    const hub = (await call(editor, "POST", "/v1/hubs", { name: "Lerngruppe" })).json().hub;
    const doc = (await call(editor, "POST", `/v1/hubs/${hub.id}/docs`, { kind: "doc", title: "Protokoll" })).json().doc;
    expect((await call(editor, "DELETE", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(204);
    expect((await call(editor, "GET", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(404);
    const entry = await entryOf(editor, doc.id);
    expect(entry).toMatchObject({ kind: "collab_doc", title: "Protokoll", scope: "organisation" });
    // A learner restores what they deleted in their group.
    expect((await restore(editor, entry!.id)).statusCode).toBe(200);
    expect((await call(editor, "GET", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(200);
    await call(editor, "DELETE", `/v1/collab-docs/${doc.id}`);
    expect((await organisation(owner)).map((i) => i.kind)).toEqual(["collab_doc"]);
    await age(doc.id, 61);
    await sweep();
    expect(await sql()`select 1 from collab_docs where id = ${doc.id}`).toHaveLength(0);
  });

  it("hides a live session's file and a translated document, and deletes their files only at the end", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const session = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Live",
        scheduledStart: new Date(Date.now() + 3_600_000).toISOString(),
      })
    ).json().session;
    const fileId = crypto.randomUUID();
    const liveKey = `live-files/${tenantId}/${session.id}/${fileId}`;
    await ctx.services.store.put(liveKey, Buffer.from("folie"));
    await sql()`insert into live_session_files (id, tenant_id, session_id, uploaded_by, name, size_bytes, storage_key)
      values (${fileId}, ${tenantId}, ${session.id}, ${trainer.user.id}, 'folien.pdf', 5, ${liveKey})`;
    expect((await call(trainer, "DELETE", `/v1/live-sessions/${session.id}/files/${fileId}`)).statusCode).toBe(204);
    const seen = () =>
      withTenant(sql(), { tenantId, system: true }, (tx) => tx`select 1 from live_session_files where id = ${fileId}`);
    expect(await seen()).toHaveLength(0);
    expect(await entryOf(trainer, fileId)).toMatchObject({ kind: "live_file", title: "folien.pdf" });
    expect((await restore(owner, await entryId(fileId))).statusCode).toBe(200);
    expect(await seen()).toHaveLength(1);

    const docId = crypto.randomUUID();
    const resultKey = `translations/${tenantId}/${docId}/result.pdf`;
    await ctx.services.store.put(resultKey, Buffer.from("übersetzt"));
    await sql()`insert into translation_documents (id, tenant_id, filename, content_type, size_bytes, target, deepl_id, deepl_key, status, result_key, created_by)
      values (${docId}, ${tenantId}, 'vertrag.pdf', 'application/pdf', 9, 'EN-GB', 'd1', 'sealed', 'done', ${resultKey}, ${trainer.user.id})`;
    expect((await call(trainer, "DELETE", `/v1/translate/documents/${docId}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", "/v1/translate/documents")).json().documents).toEqual([]);
    expect((await call(trainer, "GET", `/v1/translate/documents/${docId}`)).statusCode).toBe(404);
    expect(await ctx.services.store.get(resultKey)).not.toBeNull();
    expect(await entryOf(trainer, docId)).toMatchObject({ kind: "translation_document", title: "vertrag.pdf (EN-GB)" });

    // Both for good: the files leave the store.
    await call(trainer, "DELETE", `/v1/live-sessions/${session.id}/files/${fileId}`);
    await age(fileId, 61);
    await age(docId, 61);
    await sweep();
    expect(await sql()`select 1 from live_session_files where id = ${fileId}`).toHaveLength(0);
    expect(await sql()`select 1 from translation_documents where id = ${docId}`).toHaveLength(0);
    expect(await ctx.services.store.get(liveKey)).toBeNull();
    expect(await ctx.services.store.get(resultKey)).toBeNull();
  });
});

describe("a person's own content in the trash", () => {
  async function workspace() {
    const owner = await signup(ctx.app);
    const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"], IP);
    const mentee = await addUser(ctx.app, owner, "student", IP);
    await call(mentor, "PUT", "/v1/mentors/me", { headline: "Coach" });
    const slots = (
      await call(mentor, "POST", "/v1/mentors/me/slots", { startsAt: new Date(Date.now() + 86_400_000).toISOString() })
    ).json().slots;
    const booking = (await call(mentee, "POST", "/v1/bookings", { slotId: slots[0].id, topic: "Führen" })).json()
      .booking as Booking;
    return {
      owner,
      mentor,
      mentee,
      url: `/v1/mentoring/workspaces/${booking.workspaceId}`,
      workspaceId: booking.workspaceId,
    };
  }

  it("keeps a mentoring file and board to the two people: either restores, the administrators never see it", async () => {
    const { owner, mentor, mentee, url, workspaceId } = await workspace();
    const tenantId = owner.user.tenantId;
    const fileId = crypto.randomUUID();
    const key = `mentoring-files/${tenantId}/${workspaceId}/${fileId}`;
    await ctx.services.store.put(key, Buffer.from("cv"));
    await sql()`insert into mentoring_files (id, tenant_id, workspace_id, uploaded_by, name, size_bytes, storage_key)
      values (${fileId}, ${tenantId}, ${workspaceId}, ${mentee.user.id}, 'lebenslauf.pdf', 2, ${key})`;
    // The mentor deletes the mentee's file.
    expect((await call(mentor, "DELETE", `${url}/files/${fileId}`)).statusCode).toBe(204);
    expect((await call(mentee, "GET", `${url}/files`)).json().files).toEqual([]);
    expect(await entryOf(mentee, fileId)).toMatchObject({
      kind: "mentoring_file",
      scope: "personal",
      deletedByMe: false,
    });
    expect(await entryOf(mentor, fileId)).toMatchObject({ kind: "mentoring_file", deletedByMe: true });
    expect(await organisation(owner)).toEqual([]);
    expect((await restore(owner, await entryId(fileId))).statusCode).toBe(404);
    expect((await restore(mentee, await entryId(fileId))).statusCode).toBe(200);
    expect((await call(mentor, "GET", `${url}/files`)).json().files.map((f: { id: string }) => f.id)).toEqual([fileId]);

    const board = (await call(mentee, "POST", `${url}/whiteboards`, { title: "Skizze" })).json().whiteboard;
    expect((await call(mentee, "DELETE", `${url}/whiteboards/${board.id}`)).statusCode).toBe(204);
    expect((await call(mentor, "GET", `${url}/library`)).json().items).toEqual([]);
    // Whoever made it or deleted it restores it: here the mentee alone.
    expect((await restore(mentor, await entryId(board.id))).statusCode).toBe(404);
    expect((await restore(mentee, await entryId(board.id))).statusCode).toBe(200);
    expect((await call(mentor, "GET", `${url}/library`)).json().items.map((i: { id: string }) => i.id)).toEqual([
      board.id,
    ]);

    // For good: the file leaves the store.
    await call(mentee, "DELETE", `${url}/files/${fileId}`);
    expect((await call(mentee, "DELETE", `/v1/trash/${await entryId(fileId)}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from mentoring_files where id = ${fileId}`).toHaveLength(0);
    expect(await ctx.services.store.get(key)).toBeNull();
  });

  it("puts a trainer's lab project and Git repository in their own trash; clones stop, the name stays taken", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const project = (await call(trainer, "POST", "/v1/lab-projects", { title: "Seite", language: "web" })).json()
      .project;
    // A running lab is stopped first.
    await sql()`insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status)
      values (${owner.user.tenantId}, ${project.id}, ${trainer.user.id}, 'x', '{}', 'running')`;
    expect((await call(trainer, "DELETE", `/v1/lab-projects/${project.id}`)).json().error).toBe("lab_running");
    await sql()`update lab_sessions set status = 'stopped' where project_id = ${project.id}`;
    const state = `lab-states/${project.id}/state.bin`;
    await ctx.services.store.put(state, Buffer.from("state"));
    expect((await call(trainer, "DELETE", `/v1/lab-projects/${project.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", `/v1/lab-projects/${project.id}`)).statusCode).toBe(404);
    expect((await call(trainer, "GET", "/v1/lab-projects")).json().projects).toEqual([]);
    expect(await ctx.services.store.get(state)).not.toBeNull();
    expect(await entryOf(trainer, project.id)).toMatchObject({ kind: "lab_project", scope: "personal" });
    expect(await organisation(owner)).toEqual([]);
    expect((await restore(trainer, await entryId(project.id))).statusCode).toBe(200);
    expect((await call(trainer, "GET", `/v1/lab-projects/${project.id}`)).statusCode).toBe(200);

    const repo = (await call(trainer, "POST", "/v1/git-repos", { name: "notes", description: "" })).json().repo;
    const secret = (
      (await call(trainer, "POST", "/v1/me/tokens", { name: "git", scope: "git" })).json() as CreatedAccessToken
    ).secret;
    const refs = () =>
      ctx.app.inject({
        method: "GET",
        url: `${new URL(repo.cloneUrl).pathname}/info/refs?service=git-upload-pack`,
        headers: { authorization: `Basic ${Buffer.from(`git:${secret}`).toString("base64")}` },
      });
    expect((await refs()).statusCode).toBe(200);
    expect((await call(trainer, "DELETE", `/v1/git-repos/${repo.id}`)).statusCode).toBe(200);
    expect((await refs()).statusCode).toBe(404);
    expect((await call(trainer, "GET", "/v1/git-repos")).json().repos).toEqual([]);
    const again = await call(trainer, "POST", "/v1/git-repos", { name: "notes", description: "" });
    expect(again.json().error).toBe("git_repo_in_trash");
    expect((await restore(trainer, await entryId(repo.id))).statusCode).toBe(200);
    expect((await refs()).statusCode).toBe(200);

    // For good: the project's saved states leave the store; the repository's row goes (its folder follows with the sweep).
    await call(trainer, "DELETE", `/v1/lab-projects/${project.id}`);
    await call(trainer, "DELETE", `/v1/git-repos/${repo.id}`);
    await age(project.id, 31);
    await age(repo.id, 31);
    await sweep();
    expect(await sql()`select 1 from lab_projects where id = ${project.id}`).toHaveLength(0);
    expect(await sql()`select 1 from git_repos where id = ${repo.id}`).toHaveLength(0);
    expect(await ctx.services.store.get(state)).toBeNull();
  });

  it("erasing a member takes their lab project, repository and the files they shared from the trash along", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const project = (await call(trainer, "POST", "/v1/lab-projects", { title: "Weg", language: "web" })).json().project;
    const state = `lab-states/${project.id}/state.bin`;
    await ctx.services.store.put(state, Buffer.from("state"));
    await call(trainer, "DELETE", `/v1/lab-projects/${project.id}`);
    const repo = (await call(trainer, "POST", "/v1/git-repos", { name: "weg", description: "" })).json().repo;
    await call(trainer, "DELETE", `/v1/git-repos/${repo.id}`);
    const session = (
      await call(owner, "POST", "/v1/live-sessions", {
        title: "Live",
        scheduledStart: new Date(Date.now() + 3_600_000).toISOString(),
      })
    ).json().session;
    const fileId = crypto.randomUUID();
    const liveKey = `live-files/${tenantId}/${session.id}/${fileId}`;
    await ctx.services.store.put(liveKey, Buffer.from("x"));
    await sql()`insert into live_session_files (id, tenant_id, session_id, uploaded_by, name, size_bytes, storage_key)
      values (${fileId}, ${tenantId}, ${session.id}, ${trainer.user.id}, 'x.pdf', 1, ${liveKey})`;
    await call(owner, "DELETE", `/v1/live-sessions/${session.id}/files/${fileId}`);

    expect((await call(owner, "DELETE", `/v1/admin/users/${trainer.user.id}`)).statusCode).toBe(200);
    for (const id of [project.id, repo.id, fileId])
      expect(await sql()`select 1 from trash_items where item_id = ${id}`).toHaveLength(0);
    expect(await sql()`select 1 from lab_projects where id = ${project.id}`).toHaveLength(0);
    expect(await sql()`select 1 from git_repos where id = ${repo.id}`).toHaveLength(0);
    expect(await sql()`select 1 from live_session_files where id = ${fileId}`).toHaveLength(0);
    expect(await ctx.services.store.get(state)).toBeNull();
    expect(await ctx.services.store.get(liveKey)).toBeNull();
  });
});

describe("Creative Space drafts in the trash", () => {
  it("hides a draft with its versions; only its owner restores it; the sweep deletes it for good", async () => {
    const admin = consoleStandIn(ctx);
    const participant = () => operatorSession(ctx, uniqueSlug("draft") + "@trash.test", IP);
    const trainer = await participant();
    const student = await participant();
    expect((await admin.creative(true)).statusCode).toBe(200);
    try {
      expect((await admin.trainer(trainer.user.email, true)).statusCode).toBe(200);
      const space = (
        await call(trainer, "POST", "/v1/creative/spaces", { scope: "platform", kind: "class", title: "Atelier" })
      ).json().space;
      const base = `/v1/creative/spaces/${space.id}`;
      expect(
        (await call(trainer, "POST", `${base}/members`, { email: student.user.email, role: "student" })).statusCode,
      ).toBe(201);
      expect((await call(student, "POST", `${base}/accept`)).statusCode).toBe(200);
      const made = await call(student, "POST", `${base}/artifacts`, { title: "Studie", kind: "document" });
      expect(made.statusCode, made.body).toBe(201);
      const artifact = made.json().artifact;
      const url = `${base}/artifacts/${artifact.id}`;
      expect((await call(student, "DELETE", url, { revision: artifact.revision })).statusCode).toBe(204);
      expect((await call(student, "GET", url)).statusCode).toBe(404);
      const entry = (await mine(student)).find((i) => i.kind === "creative_draft");
      expect(entry).toMatchObject({ title: "Studie", scope: "personal", deletedByMe: true });
      expect(await mine(trainer)).toEqual([]);
      expect((await restore(trainer, entry!.id)).statusCode).toBe(404);
      expect((await restore(student, entry!.id)).statusCode).toBe(200);
      expect((await call(student, "GET", url)).statusCode).toBe(200);

      const now = (await call(student, "GET", url)).json().artifact;
      expect((await call(student, "DELETE", url, { revision: now.revision })).statusCode).toBe(204);
      await age(artifact.id, 31);
      await sweep();
      expect(await sql()`select 1 from creative_artifacts where id = ${artifact.id}`).toHaveLength(0);
      expect(await mine(student)).toEqual([]);
    } finally {
      await admin.creative(false);
    }
  });
});
