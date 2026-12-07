// An erasure reaches the end (ADR 0316): nothing of a person is left in rows, index, vectors or files; a restored
// backup's erasures run again; refused files are tried again. Erased organisations are in
// erasure-end-to-end-organisations.test.ts; fixtures in erasure-end-to-end-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { replayErasures, type EraseDeps } from "../src/compliance/erase.js";
import { ALERT_AFTER, alertStuckErasedFiles, deleteErasedFiles } from "../src/compliance/erasure-files.js";
import { parseErasureLog, saveErasureLog } from "../src/compliance/erasure-log.js";
import { type ObjectStore } from "../src/storage/store.js";
import { PASSWORD, erasureFixtures } from "./erasure-end-to-end-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const { call, stored, put, rowsPointingAt } = erasureFixtures(() => ctx);

describe("an erasure reaches the end (ADR 0316)", () => {
  it("leaves nothing of a person: rows, index, vectors, files; kept posts stay without them", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const tenant = owner.user.tenantId;
    const me = await catalogLearner(ctx, owner.slug, { name: "Lea Lernt" });
    const userId = me.user.id;
    const [{ accountId }] = (await sql`select account_id from users where id = ${userId}`) as unknown as [
      { accountId: string },
    ];
    const other = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, owner.token);
    const files: string[] = [];
    const keep = async (key: string) => {
      await put(key);
      files.push(key);
      return key;
    };

    // ── What the membership holds ────────────────────────────────────────────
    const avatar = await keep(`avatars/${tenant}/${userId}/photo.png`);
    await sql`update users set avatar_key = ${avatar} where id = ${userId}`;
    await keep(`external-evidence/${tenant}/${userId}/${randomUUID()}`);
    const submission = await keep(`assignments/${tenant}/${userId}/${lo.id}/${randomUUID()}`);
    await sql`insert into assignment_submissions (tenant_id, learning_object_id, user_id, attempt, file_key) values (${tenant}, ${lo.id}, ${userId}, 1, ${submission})`;
    // A live session of the course: their answered question is in the AI mentor's index, as is another learner's.
    const [session] = await sql<{ id: string }[]>`
      insert into live_sessions (tenant_id, title, scheduled_start, host_id, course_id) values (${tenant}, 'Office hour', now(), ${owner.user.id}, ${course.id}) returning id`;
    await sql`insert into live_questions (tenant_id, session_id, author_id, text, status, answer) values
      (${tenant}, ${session!.id}, ${userId}, 'Lea asks: why does my Service selector miss the pods?', 'answered', 'Check the labels.'),
      (${tenant}, ${session!.id}, ${other.user.id}, 'Is NodePort open on every node?', 'answered', 'Yes.')`;
    const shared = await keep(`live-files/${tenant}/${session!.id}/${randomUUID()}`);
    await sql`insert into live_session_files (tenant_id, session_id, uploaded_by, name, size_bytes, storage_key) values (${tenant}, ${session!.id}, ${userId}, 'notes.pdf', 16, ${shared})`;
    await reindexCourse(sql, tenant, course.id);
    expect(
      (await sql`select 1 from knowledge_chunks where course_id = ${course.id} and text like '%Lea asks%'`).length,
    ).toBe(1);
    // A lab project of theirs with a saved state.
    const [project] = await sql<
      { id: string }[]
    >`insert into lab_projects (tenant_id, owner_id, title, language) values (${tenant}, ${userId}, 'My API', 'python') returning id`;
    const state = await keep(`lab-states/${project!.id}/state.bin`);
    await sql`insert into lab_project_states (project_id, tenant_id, kind, bytes, storage_key, wrapped_key, iv, tag)
      values (${project!.id}, ${tenant}, 'latest', 16, ${state}, '\\x00', '\\x00', '\\x00')`;
    // A speaking recording, the language trainer and the companion's memory (their own vault).
    await sql`insert into speaking_recordings (tenant_id, user_id, learning_object_id, question_id, audio) values (${tenant}, ${userId}, ${lo.id}, 'q1', 'sealed')`;
    await sql`insert into language_profiles (tenant_id, user_id, language, profile) values (${tenant}, ${userId}, 'es', '{}')`;
    await sql`insert into companion_memories (tenant_id, user_id, kind, text, source) values (${tenant}, ${userId}, 'goal', 'sealed', 'manual')`;

    // ── What the account holds ───────────────────────────────────────────────
    const [pro] = await sql<
      { id: string }[]
    >`insert into lab_projects (account_id, title, language) values (${accountId}, 'Pro playground', 'web') returning id`;
    const proState = await keep(`lab-states/${pro!.id}/state.bin`);
    await sql`insert into lab_project_states (project_id, kind, bytes, storage_key, wrapped_key, iv, tag) values (${pro!.id}, 'latest', 16, ${proState}, '\\x00', '\\x00', '\\x00')`;
    const [ticket] = await sql<
      { id: string }[]
    >`insert into support_tickets (reporter_account_id, queue, subject, category) values (${accountId}, 'platform', 'My screenshot', 'problem') returning id`;
    const [message] = await sql<
      { id: string }[]
    >`insert into support_ticket_messages (ticket_id, author_account_id, side, body) values (${ticket!.id}, ${accountId}, 'reporter', 'See the picture') returning id`;
    const attachment = await keep(`tickets/${ticket!.id}/${randomUUID()}`);
    await sql`insert into support_ticket_files (ticket_id, message_id, filename, content_type, size_bytes, storage_key) values (${ticket!.id}, ${message!.id}, 'shot.png', 'image/png', 16, ${attachment})`;
    const [doc] = await sql<
      { id: string }[]
    >`insert into pro_documents (account_id, title, filename, bytes) values (${accountId}, 'My notes', 'notes.md', 10) returning id`;
    await sql`insert into pro_document_chunks (document_id, account_id, text) values (${doc!.id}, ${accountId}, 'what I wrote myself')`;
    // Their personal course (ADR 0251): its cover, handout, video, slides, index and vector.
    const [mine] = await sql<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${tenant}, ${`mine-${randomUUID().slice(0, 8)}`}, 'My own course', 'Built for Lea', ${userId}, ${accountId}) returning id`;
    const [mod] = await sql<
      { id: string }[]
    >`insert into course_modules (tenant_id, course_id, title, position) values (${tenant}, ${mine!.id}, 'One', 0) returning id`;
    const [slides] = await sql<
      { id: string }[]
    >`insert into presentations (tenant_id, kind, title) values (${tenant}, 'canvas', 'My slides') returning id`;
    const [videoLo] = await sql<
      { id: string }[]
    >`insert into learning_objects (tenant_id, module_id, type, title, position) values (${tenant}, ${mod!.id}, 'video', 'My video', 0) returning id`;
    await sql`insert into learning_objects (tenant_id, module_id, type, title, position, content) values
      (${tenant}, ${mod!.id}, 'presentation', 'My slides', 1, ${sql.json({ presentationId: slides!.id })}),
      (${tenant}, ${mod!.id}, 'reading', 'My page', 2, ${sql.json({ body: "Lea's own project, step by step." })})`;
    const [video] = await sql<{ id: string }[]>`
      insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, created_by) values (${tenant}, ${videoLo!.id}, 'me.mp4', 'video/mp4', 16, ${userId}) returning id`;
    await keep(`videos/${tenant}/${video!.id}/source`);
    await keep(`presentations/${tenant}/${slides!.id}/img/one.png`);
    await keep(`covers/${tenant}/${mine!.id}/cover.png`);
    // A picture in its lesson text (ADR 0562): its row goes with the course, its file with the erasure.
    const picture = await keep(`lesson-pictures/${tenant}/${mine!.id}/AAAAAAAAAAAAAAAA.png`);
    await sql`insert into lesson_pictures (tenant_id, course_id, storage_key, size_bytes, width, height, source) values (${tenant}, ${mine!.id}, ${picture}, 16, 1, 1, 'upload')`;
    // Its audio version (ADR 0438), in the platform's cache: the episode only it uses goes, one another course of the
    // organisation uses too (the same lesson read the same way) stays.
    const episode = async (key: string) => {
      const storeKey = `course-audio/platform/${key}.mp3`;
      await put(storeKey);
      const [e] = await sql<{ id: string }[]>`
        insert into audio_episodes (tenant_id, key, style, language, script, store_key)
        values (null, ${key}, 'read', 'en', ${sql.json({ text: "Step by step." })}, ${storeKey}) returning id`;
      return { id: e!.id, storeKey };
    };
    const ownAudio = await episode(randomUUID().replace(/-/g, "").repeat(2));
    const sharedAudio = await episode(randomUUID().replace(/-/g, "").repeat(2));
    // The platform's cache is every organisation's: a course of another organisation using an episode keeps it too.
    const elsewhereAudio = await episode(randomUUID().replace(/-/g, "").repeat(2));
    const stranger = await signup(ctx.app);
    const theirs = (await draftCourse(ctx.app, stranger.token, "Their course")).course as { id: string };
    files.push(ownAudio.storeKey);
    await sql`insert into course_audio_items (course_id, style, position, episode_id, title) values
      (${mine!.id}, 'read', 0, ${ownAudio.id}, 'My page'), (${mine!.id}, 'read', 1, ${sharedAudio.id}, 'Shared'),
      (${course.id}, 'read', 0, ${sharedAudio.id}, 'Shared'), (${mine!.id}, 'read', 2, ${elsewhereAudio.id}, 'Elsewhere'),
      (${theirs.id}, 'read', 0, ${elsewhereAudio.id}, 'Elsewhere')`;
    const handout = await keep(`course-files/${tenant}/${mine!.id}/${randomUUID()}`);
    await sql`insert into course_files (tenant_id, course_id, name, size_bytes, storage_key) values (${tenant}, ${mine!.id}, 'plan.pdf', 16, ${handout})`;
    await reindexCourse(sql, tenant, mine!.id);
    expect((await sql`select 1 from knowledge_chunks where course_id = ${mine!.id}`).length).toBeGreaterThan(0);
    await sql`insert into public_course_vectors (course_id, source_hash, embedding) values (${mine!.id}, 'h', ${[0.1, 0.2]})`;
    // A post on the community board: it stays, without them (ADR 0083).
    const [area] = await sql<
      { id: string }[]
    >`insert into community_areas (kind, title) values ('general', ${`Board ${randomUUID().slice(0, 6)}`}) returning id`;
    const [topic] = await sql<
      { id: string }[]
    >`insert into community_topics (area_id, title, author_id) values (${area!.id}, 'Selectors', ${accountId}) returning id`;
    const [post] = await sql<
      { id: string }[]
    >`insert into community_posts (topic_id, author_id, body) values (${topic!.id}, ${accountId}, 'Labels must match exactly.') returning id`;

    for (const key of files) expect(await stored(key), key).toBe(true);

    // ── The person deletes their account ─────────────────────────────────────
    const res = await call("DELETE", "/v1/me/account", me.token, { confirm: "delete", password: PASSWORD });
    expect(res.statusCode, res.body).toBe(202);
    // Deleted for good 48 hours later.
    await ctx.app.finishAccountDeletions(new Date(Date.now() + 49 * 60 * 60_000));

    // No file is left, nothing waits to be deleted.
    for (const key of files) expect(await stored(key), key).toBe(false);
    expect(await sql`select 1 from audio_episodes where id = ${ownAudio.id}`).toHaveLength(0);
    expect(await sql`select 1 from audio_episodes where id = ${sharedAudio.id}`).toHaveLength(1);
    expect(await stored(sharedAudio.storeKey)).toBe(true);
    expect(await sql`select 1 from audio_episodes where id = ${elsewhereAudio.id}`).toHaveLength(1);
    expect(await stored(elsewhereAudio.storeKey)).toBe(true);
    const log = await sql<
      { id: string; kind: string; tenantId: string | null; userId: string | null; accountId: string | null }[]
    >`
      select id, kind, tenant_id, user_id, account_id from erasure_log where user_id = ${userId} or account_id = ${accountId} order by erased_at`;
    expect(log.map((e) => e.kind)).toEqual(["membership", "account"]);
    expect(log[0]).toMatchObject({ tenantId: tenant, userId, accountId });
    expect(
      (await sql`select 1 from erasure_file_cleanup where erasure_id in ${sql(log.map((e) => e.id))}`).length,
    ).toBe(0);
    // The log's copy outside the database has both, ids and times only.
    const copy = parseErasureLog(await readFile(ctx.config.erasureLogFile, "utf8"));
    expect(copy.filter((e) => log.some((l) => l.id === e.id))).toHaveLength(2);
    expect(await readFile(ctx.config.erasureLogFile, "utf8")).not.toContain("Lea");

    // No row anywhere points at them any more, except the one record kept by design: the notice to
    // the organisation that it got their data (Art. 19 GDPR, ADR 0293), tied to the pseudonymised row.
    const left = await rowsPointingAt(userId, accountId);
    expect(left).toEqual({ "person_rights_notices.user_id": 1 });
    // The ticket system is the console's (ADR 0457), without keys to the portal's tables: there, only
    // that notice's ticket names them.
    const [ticketRows] = await sql<{ tickets: number; messages: number; events: number; byAccount: number }[]>`
      select (select count(*)::int from support_tickets where reporter_user_id = ${userId}) as tickets,
        (select count(*)::int from support_ticket_messages where author_user_id = ${userId}) as messages,
        (select count(*)::int from support_ticket_events where actor_user_id = ${userId}) as events,
        (select count(*)::int from support_tickets where reporter_account_id = ${accountId}) +
        (select count(*)::int from support_ticket_messages where author_account_id = ${accountId}) as by_account`;
    expect(ticketRows).toEqual({ tickets: 1, messages: 1, events: 1, byAccount: 0 });
    const notices = await sql<{ category: string; body: string }[]>`
      select t.category, m.body from support_tickets t join support_ticket_messages m on m.ticket_id = t.id where t.reporter_user_id = ${userId}`;
    expect(notices.map((n) => n.category)).toEqual(["privacy"]);
    expect(notices[0]!.body).not.toContain("Lea");

    // The index: their question is gone, the other learner's is indexed again; the personal course's
    // passages and vector went with it, and so did its media rows.
    const chunks = await sql<
      { text: string }[]
    >`select text from knowledge_chunks where course_id = ${course.id} and kind = 'live_qa'`;
    expect(chunks.map((c) => c.text)).toEqual([expect.stringContaining("NodePort")]);
    expect((await sql`select 1 from knowledge_chunks where course_id = ${mine!.id}`).length).toBe(0);
    expect((await sql`select 1 from public_course_vectors where course_id = ${mine!.id}`).length).toBe(0);
    expect((await sql`select 1 from video_assets where id = ${video!.id}`).length).toBe(0);
    expect((await sql`select 1 from presentations where id = ${slides!.id}`).length).toBe(0);
    expect((await sql`select 1 from pro_document_chunks where document_id = ${doc!.id}`).length).toBe(0);
    // Kept by design: the post, with no author; its search index is built from the text alone.
    const [kept] = await sql<
      { authorId: string | null; body: string }[]
    >`select author_id, body from community_posts where id = ${post!.id}`;
    expect(kept).toEqual({ authorId: null, body: "Labels must match exactly." });
    expect(
      (
        await sql`select 1 from community_posts where id = ${post!.id} and to_tsvector('simple', body) @@ to_tsquery('simple', 'lea')`
      ).length,
    ).toBe(0);
  }, 120_000);

  it("runs the erasures again that a restored backup undid", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    // The restored backup still has this learner and their photo; the log's copy says they were erased since.
    const learner = await addUser(ctx.app, owner, "student");
    const tenant = owner.user.tenantId;
    const avatar = `avatars/${tenant}/${learner.user.id}/photo.png`;
    await put(avatar);
    await sql`update users set avatar_key = ${avatar} where id = ${learner.user.id}`;
    const [acc] = await sql<
      { id: string }[]
    >`insert into accounts (email, name) values (${`gone-${randomUUID().slice(0, 8)}@example.com`}, 'Gone Again') returning id`;
    const [pro] = await sql<
      { id: string }[]
    >`insert into lab_projects (account_id, title, language) values (${acc!.id}, 'Old playground', 'web') returning id`;
    const proFile = `lab-states/${pro!.id}`;
    await put(`${proFile}/state.bin`);
    const file = join(await mkdtemp(join(tmpdir(), "erasure-log-")), "erasure-log.jsonl");
    const at = new Date(Date.now() - 3600_000).toISOString();
    const entries = [
      {
        id: randomUUID(),
        kind: "membership",
        tenantId: tenant,
        userId: learner.user.id,
        accountId: null,
        erasedAt: at,
      },
      { id: randomUUID(), kind: "account", tenantId: null, userId: null, accountId: acc!.id, erasedAt: at },
      // Someone the restored database never had.
      { id: randomUUID(), kind: "membership", tenantId: tenant, userId: randomUUID(), accountId: null, erasedAt: at },
    ];
    await writeFile(file, entries.map((e) => JSON.stringify(e)).join("\n") + "\nnot an entry\n");

    const deps: EraseDeps = { ...ctx.services, erasureLogFile: file };
    expect(await replayErasures(deps)).toEqual({ replayed: 3, failed: [], queued: [] });
    const [u] = await sql<
      { name: string; erasedAt: Date | null }[]
    >`select name, erased_at from users where id = ${learner.user.id}`;
    expect(u!.name).toBe("Deleted user");
    expect(u!.erasedAt).not.toBeNull();
    expect(await stored(avatar)).toBe(false);
    expect((await sql`select 1 from accounts where id = ${acc!.id}`).length).toBe(0);
    expect(await stored(proFile)).toBe(false);
    // The entries are back in the database under their own ids, so a second start does nothing.
    expect((await sql`select 1 from erasure_log where id in ${sql(entries.map((e) => e.id))}`).length).toBe(3);
    expect(await replayErasures(deps)).toEqual({ replayed: 0, failed: [], queued: [] });
    const [audit] = await sql<{ details: { afterRestore?: boolean } }[]>`
      select details from audit_log where tenant_id = ${tenant} and action = 'user.erased' and target = ${`user:${learner.user.id}`}`;
    expect(audit!.details.afterRestore).toBe(true);

    // An older table never shortens the file: what it lacks stays in the copy.
    await sql`delete from erasure_log where id = ${entries[2]!.id}`;
    const saved = await saveErasureLog(sql, file);
    expect(saved.map((e) => e.id)).toEqual(expect.arrayContaining(entries.map((e) => e.id)));
  }, 60_000);

  it("tries a file the store refused again, and tells the platform's team when it keeps failing", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const key = `avatars/${owner.user.tenantId}/${learner.user.id}`;
    await put(`${key}/photo.png`);
    const broken: ObjectStore = Object.assign(Object.create(ctx.services.store) as ObjectStore, {
      deletePrefix: async () => {
        throw new Error("store unavailable");
      },
    });
    const res = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${learner.user.id}`,
      headers: bearer(owner.token),
    });
    expect(res.statusCode, res.body).toBe(200);
    // The real store deleted it right away; queue it again to see a store that refuses.
    const [entry] = await sql<{ id: string }[]>`select id from erasure_log where user_id = ${learner.user.id}`;
    await put(`${key}/photo.png`);
    await sql`insert into erasure_file_cleanup (object_key, erasure_id) values (${key}, ${entry!.id})`;
    for (let i = 0; i < ALERT_AFTER; i++) {
      expect(await deleteErasedFiles({ sql, store: broken }, { erasureId: entry!.id })).toBe(0);
      await sql`update erasure_file_cleanup set retry_at = now() where object_key = ${key}`;
    }
    const [row] = await sql<
      { attempts: number; lastError: string }[]
    >`select attempts, last_error from erasure_file_cleanup where object_key = ${key}`;
    expect(row).toEqual({ attempts: ALERT_AFTER, lastError: "store unavailable" });
    const tickets = { sql, mailer: ctx.services.mailer, config: ctx.config, log: { warn: () => {} } };
    const ticketId = await alertStuckErasedFiles(tickets);
    expect(ticketId).not.toBeNull();
    const [ticket] = await sql<
      { queue: string; category: string; subject: string }[]
    >`select queue, category, subject from support_tickets where id = ${ticketId}`;
    expect(ticket).toMatchObject({ queue: "platform", category: "server" });
    expect(await alertStuckErasedFiles(tickets)).toBeNull(); // once per file
    // The store works again: it goes.
    expect(await deleteErasedFiles({ sql, store: ctx.services.store }, { erasureId: entry!.id })).toBe(1);
    expect(await stored(key)).toBe(false);
  }, 60_000);
});
