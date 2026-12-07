import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, TrashItemView } from "@academy/contracts";
import { eraseAccount } from "../src/compliance/erase.js";
import { searchOwnDocuments } from "../src/pro/core.js";
import { sweepTrash } from "../src/trash/trash.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/**
 * The trash for content (ADR 0325): deleting moves content to the trash, hidden everywhere; the
 * person who deleted it restores it for 30 days, the organisation's administrators for 60; then the
 * sweep deletes it for good, with its files and its copies at providers. Erasure takes it along.
 */
let ctx: TestContext;
const IP = "198.51.100.71";
const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, remoteAddress: IP, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const mine = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/trash")).json<{ items: TrashItemView[] }>().items;
const organisation = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/trash")).json<{ items: TrashItemView[] }>().items;
/** Moves an item's time in the trash back by some days. */
const age = (itemId: string, days: number) => sql()`
  update trash_items set deleted_at = deleted_at - make_interval(days => ${days}), purge_after = purge_after - make_interval(days => ${days}) where item_id = ${itemId}`;
const sweep = () => sweepTrash({ sql: sql(), store: ctx.services.store });

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx?.close();
});

describe("the trash for organisation content", () => {
  it("hides a deleted presentation everywhere; its author restores it within 30 days, not after", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const p = (await call(trainer, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe" })).json()
      .presentation;
    const board = (await call(trainer, "POST", "/v1/whiteboards", { title: "Skizze" })).json().whiteboard;

    expect((await call(trainer, "DELETE", `/v1/presentations/${p.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(204);
    // Gone from lists, single reads, edits and what a diagram can link to.
    expect((await call(trainer, "GET", "/v1/presentations")).json().presentations).toEqual([]);
    expect((await call(trainer, "GET", `/v1/presentations/${p.id}`)).statusCode).toBe(404);
    expect((await call(trainer, "PATCH", `/v1/presentations/${p.id}`, { title: "Neu" })).statusCode).toBe(404);
    expect((await call(trainer, "GET", "/v1/whiteboards")).json().whiteboards).toEqual([]);
    const targets = JSON.stringify((await call(trainer, "GET", "/v1/diagrams/content")).json());
    expect(targets).not.toContain(p.id);
    expect(targets).not.toContain(board.id);
    // The row is still there, marked.
    const [row] = await sql()<{ trashedAt: Date | null }[]>`select trashed_at from presentations where id = ${p.id}`;
    expect(row!.trashedAt).not.toBeNull();

    const items = await mine(trainer);
    expect(items.map((i) => i.kind).sort()).toEqual(["presentation", "whiteboard"]);
    const deck = items.find((i) => i.kind === "presentation")!;
    expect(deck).toMatchObject({ title: "Erste Hilfe", scope: "organisation", deletedByMe: true, daysLeft: 29 });
    expect(new Date(deck.purgeAt).getTime() - new Date(deck.deletedAt).getTime()).toBe(60 * 86_400_000);
    // Another trainer of the organisation sees nothing of it in their own trash.
    const colleague = await addUser(ctx.app, owner, "trainer", IP);
    expect(await mine(colleague)).toEqual([]);
    expect((await call(colleague, "POST", `/v1/trash/${deck.id}/restore`)).statusCode).toBe(404);

    expect((await call(trainer, "POST", `/v1/trash/${deck.id}/restore`)).json()).toEqual({ ok: true });
    expect(
      (await call(trainer, "GET", "/v1/presentations")).json().presentations.map((x: { id: string }) => x.id),
    ).toEqual([p.id]);
    expect((await call(trainer, "GET", `/v1/presentations/${p.id}`)).json().presentation.title).toBe("Erste Hilfe");

    // After 30 days the author can't any more; the organisation's administrators still can.
    const wb = items.find((i) => i.kind === "whiteboard")!;
    await age(board.id, 31);
    expect(await mine(trainer)).toEqual([]);
    expect((await call(trainer, "POST", `/v1/trash/${wb.id}/restore`)).statusCode).toBe(404);
    expect((await call(trainer, "DELETE", `/v1/trash/${wb.id}`)).statusCode).toBe(404);
    expect((await organisation(owner)).map((i) => i.id)).toEqual([wb.id]);
    expect((await organisation(owner))[0]).toMatchObject({ daysLeft: 28, deletedBy: trainer.user.name });
    expect((await call(trainer, "GET", "/v1/admin/trash")).statusCode).toBe(403);
    expect((await call(owner, "POST", `/v1/trash/${wb.id}/restore`)).statusCode).toBe(200);
    expect((await call(trainer, "GET", "/v1/whiteboards")).json().whiteboards.map((x: { id: string }) => x.id)).toEqual(
      [board.id],
    );
  });

  it("keeps another organisation's administrators out", async () => {
    const owner = await signup(ctx.app);
    const other = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const created = await call(trainer, "POST", "/v1/question-banks", { title: "Fragen", questions: [] });
    expect(created.statusCode, created.body).toBe(201);
    const bankId = created.json().bank.id as string;
    expect((await call(trainer, "DELETE", `/v1/question-banks/${bankId}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", "/v1/question-banks")).json().banks).toEqual([]);
    const [item] = await organisation(owner);
    expect(item).toMatchObject({ kind: "question_bank", title: "Fragen" });
    expect(await organisation(other)).toEqual([]);
    expect((await call(other, "POST", `/v1/trash/${item!.id}/restore`)).statusCode).toBe(404);
    expect((await call(other, "DELETE", `/v1/trash/${item!.id}`)).statusCode).toBe(404);
    // A learner of the organisation neither.
    const learner = await addUser(ctx.app, owner, "student", IP);
    expect((await call(learner, "POST", `/v1/trash/${item!.id}/restore`)).statusCode).toBe(404);
    expect(await organisation(owner)).toHaveLength(1);
  });

  it("deletes a video for good only after 60 days: its files and its copy at the provider go then, not at the click", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const [v] = await sql()<{ id: string }[]>`
      insert into video_assets (tenant_id, original_filename, content_type, size_bytes, language, created_by, title, kind, status, ai_provider, source_key)
      values (${tenantId}, 'clip.mp4', 'video/mp4', 1000, 'en', ${owner.user.id}, 'Begrüßung', 'video', 'ready', 'heygen', 'x') returning id`;
    await sql()`
      insert into avatar_jobs (tenant_id, provider, kind, title, request, status, external_ids, video_asset_ids, state, created_by)
      values (${tenantId}, 'heygen', 'video', 'Begrüßung', ${sql().json({ provider: "heygen", kind: "video" })}, 'done', ${sql().array(["hv_trash_1"])}, ${sql().array([v!.id])}::uuid[], '{}', ${owner.user.id})`;
    const key = `videos/${tenantId}/${v!.id}/source`;
    await sql()`update video_assets set source_key = ${key} where id = ${v!.id}`;
    await ctx.services.store.put(key, Buffer.from("video"));

    const res = await call(owner, "DELETE", `/v1/videos/${v!.id}`);
    expect(res.json()).toEqual({ atProviders: [{ provider: "heygen", status: "queued" }] });
    const queued = () =>
      sql()<{ externalId: string }[]>`select external_id from provider_deletions where tenant_id = ${tenantId}`;
    expect(await queued()).toEqual([]);
    expect(await ctx.services.store.get(key)).not.toBeNull();

    await age(v!.id, 59);
    expect(await sweep()).toBe(0);
    expect(await ctx.services.store.get(key)).not.toBeNull();
    await age(v!.id, 2);
    expect(await sweep()).toBeGreaterThanOrEqual(1);
    expect(await sql()`select 1 from video_assets where id = ${v!.id}`).toHaveLength(0);
    expect(await sql()`select 1 from trash_items where item_id = ${v!.id}`).toHaveLength(0);
    expect((await queued()).map((q) => q.externalId)).toEqual(["hv_trash_1"]);
    expect(await ctx.services.store.get(key)).toBeNull();
  });

  it("deletes for good at once from the trash, by the person who deleted it", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const p = (await call(trainer, "POST", "/v1/presentations", { kind: "canvas", title: "Weg damit" })).json()
      .presentation;
    const key = `presentations/${owner.user.tenantId}/${p.id}/img/a.png`;
    await ctx.services.store.put(key, Buffer.from("png"));
    expect((await call(trainer, "DELETE", `/v1/presentations/${p.id}`)).statusCode).toBe(204);
    const [item] = await mine(trainer);
    expect((await call(trainer, "DELETE", `/v1/trash/${item!.id}`)).json()).toEqual({ ok: true });
    expect(await sql()`select 1 from presentations where id = ${p.id}`).toHaveLength(0);
    expect(await ctx.services.store.get(key)).toBeNull();
    expect(await mine(trainer)).toEqual([]);
    expect((await call(trainer, "POST", `/v1/trash/${item!.id}/restore`)).statusCode).toBe(404);
  });

  it("restores or deletes, never both and never with an error, when both come at once", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    for (let round = 0; round < 10; round++) {
      const board = (await call(trainer, "POST", "/v1/whiteboards", { title: `Wettlauf ${round}` })).json().whiteboard;
      expect((await call(trainer, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(204);
      const item = (await mine(trainer)).find((i) => i.title === `Wettlauf ${round}`)!;
      const [restored, deleted] = await Promise.all([
        call(trainer, "POST", `/v1/trash/${item.id}/restore`),
        call(trainer, "DELETE", `/v1/trash/${item.id}`),
      ]);
      const codes = [restored.statusCode, deleted.statusCode].sort();
      expect(codes, `${restored.body} ${deleted.body}`).toEqual([200, 404]);
      const [row] = await sql()<
        { trashedAt: Date | null }[]
      >`select trashed_at from whiteboards where id = ${board.id}`;
      // Back without a mark, or gone with its entry.
      expect(restored.statusCode === 200 ? row?.trashedAt : row).toBeFalsy();
      expect(await sql()`select 1 from trash_items where id = ${item.id}`).toHaveLength(0);
    }
  });
});

describe("a person's own content in the trash", () => {
  it("keeps a member's note for them alone, 30 days, and erasing the member takes it along", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer", IP);
    const ana = await addUser(ctx.app, owner, "student", IP);
    const { course, lo } = await draftCourse(ctx.app, trainer.token);
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`, {});
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Merken" }] }] };
    const note = (await call(ana, "POST", "/v1/notes", { learningObjectId: lo.id, doc })).json().note;
    expect((await call(ana, "DELETE", `/v1/notes/${note.id}`)).statusCode).toBe(200);
    expect((await call(ana, "GET", `/v1/courses/${course.id}/notes`)).json().notes).toEqual([]);
    expect((await call(ana, "GET", "/v1/me/notes")).json().notes).toEqual([]);
    const [item] = await mine(ana);
    expect(item).toMatchObject({ kind: "note", scope: "personal", title: lo.title, daysLeft: 29 });
    expect(new Date(item!.purgeAt).getTime() - new Date(item!.deletedAt).getTime()).toBe(30 * 86_400_000);
    // Not the organisation's: its administrators neither see nor restore it.
    expect(await organisation(owner)).toEqual([]);
    expect((await call(owner, "POST", `/v1/trash/${item!.id}/restore`)).statusCode).toBe(404);
    expect((await call(ana, "POST", `/v1/trash/${item!.id}/restore`)).statusCode).toBe(200);
    expect((await call(ana, "GET", `/v1/courses/${course.id}/notes`)).json().notes).toHaveLength(1);

    // In the trash again; the member is erased: the note and its entry go at once.
    expect((await call(ana, "DELETE", `/v1/notes/${note.id}`)).statusCode).toBe(200);
    expect((await call(owner, "DELETE", `/v1/admin/users/${ana.user.id}`)).statusCode).toBe(200);
    expect(await sql()`select 1 from learner_notes where id = ${note.id}`).toHaveLength(0);
    expect(await sql()`select 1 from trash_items where item_id = ${note.id}`).toHaveLength(0);
    // The sweep deletes a person's own item after 30 days.
    const ben = await addUser(ctx.app, owner, "student", IP);
    const second = (await call(ben, "POST", "/v1/notes", { learningObjectId: lo.id, doc })).json().note;
    await call(ben, "DELETE", `/v1/notes/${second.id}`);
    await age(second.id, 31);
    await sweep();
    expect(await sql()`select 1 from learner_notes where id = ${second.id}`).toHaveLength(0);
  });

  it("keeps a free learner's Pro document and post 30 days for them; erasing the account takes the trash along", async () => {
    const email = uniqueSlug("trash") + "@trash.test";
    const learner = await operatorSession(ctx, email, IP);
    const accountId = (await sql()<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id;
    await sql()`insert into platform_plans (account_id) values (${accountId})`;

    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/pro/documents",
      remoteAddress: IP,
      headers: {
        ...bearer(learner.token),
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent("Chemie.md"),
      },
      payload: Buffer.from("# Säuren\n\nSäuren geben Protonen ab."),
    });
    const docId = r.json().documents[0].id as string;
    expect(await searchOwnDocuments(sql(), accountId, "Protonen")).toHaveLength(1);
    expect((await call(learner, "DELETE", `/v1/pro/documents/${docId}`)).json().documents).toEqual([]);
    expect(await searchOwnDocuments(sql(), accountId, "Protonen")).toEqual([]);
    const deck = (await call(learner, "POST", "/v1/pro/decks", { title: "Vokabeln" })).json().decks[0];
    await call(learner, "POST", `/v1/pro/decks/${deck.id}/cards`, { front: "acid", back: "Säure" });
    expect((await call(learner, "DELETE", `/v1/pro/decks/${deck.id}`)).json().decks).toEqual([]);
    expect((await call(learner, "GET", `/v1/pro/decks/${deck.id}/cards`)).statusCode).toBe(404);
    expect((await call(learner, "GET", "/v1/pro/review")).json().cards).toEqual([]);

    let items = await mine(learner);
    expect(items.map((i) => i.kind).sort()).toEqual(["pro_deck", "pro_document"]);
    expect(items.every((i) => i.scope === "personal" && i.deletedByMe && i.daysLeft === 29)).toBe(true);
    const deckItem = items.find((i) => i.kind === "pro_deck")!;
    expect((await call(learner, "POST", `/v1/trash/${deckItem.id}/restore`)).statusCode).toBe(200);
    expect((await call(learner, "GET", `/v1/pro/decks/${deck.id}/cards`)).json().cards).toHaveLength(1);

    // A post of theirs on the board, deleted: hidden at once, its text kept until it is deleted for good.
    const area = (await call(learner, "GET", "/v1/community"))
      .json()
      .areas.find((a: { kind: string; title: string }) => a.kind === "general" && a.title === "Fragen zum Lernen");
    const topic = (
      await call(learner, "POST", "/v1/community/topics", {
        areaId: area.id,
        title: "Hilfe zu Säuren",
        body: "Was ist ein Proton?",
      })
    ).json();
    const reply = (
      await call(learner, "POST", `/v1/community/topics/${topic.topic.id}/posts`, { body: "Ein Kernteilchen." })
    ).json().posts[1];
    const after = (await call(learner, "DELETE", `/v1/community/posts/${reply.id}`)).json();
    expect(after.posts[1]).toMatchObject({ deleted: true, body: "" });
    const [kept] = await sql()<{ body: string }[]>`select body from community_posts where id = ${reply.id}`;
    expect(kept!.body).toBe("Ein Kernteilchen.");
    const search = (await call(learner, "GET", `/v1/community/topics?q=${encodeURIComponent("Kernteilchen")}`)).json()
      .topics;
    expect(search).toEqual([]);
    items = await mine(learner);
    const postItem = items.find((i) => i.kind === "community_post")!;
    expect(postItem.title).toContain("Ein Kernteilchen.");
    expect((await call(learner, "POST", `/v1/trash/${postItem.id}/restore`)).statusCode).toBe(200);
    expect((await call(learner, "GET", `/v1/community/topics/${topic.topic.id}`)).json().posts[1]).toMatchObject({
      deleted: false,
      body: "Ein Kernteilchen.",
    });
    await call(learner, "DELETE", `/v1/community/posts/${reply.id}`);
    await call(learner, "DELETE", `/v1/pro/decks/${deck.id}`);

    // The account is erased: everything in its trash goes at once.
    expect(await eraseAccount({ sql: sql(), store: ctx.services.store }, accountId)).toBe(true);
    expect(await sql()`select 1 from trash_items where account_id = ${accountId}`).toHaveLength(0);
    expect(await sql()`select 1 from pro_documents where id = ${docId}`).toHaveLength(0);
    const [wiped] = await sql()<
      { body: string; deletedAt: Date | null }[]
    >`select body, deleted_at from community_posts where id = ${reply.id}`;
    expect(wiped).toMatchObject({ body: "" });
    expect(wiped!.deletedAt).not.toBeNull();
  });

  it("purges a post's text after 30 days in the trash", async () => {
    const learner = await operatorSession(ctx, uniqueSlug("post") + "@trash.test", IP);
    const area = (await call(learner, "GET", "/v1/community"))
      .json()
      .areas.find((a: { kind: string; title: string }) => a.kind === "general" && a.title === "Fragen zum Lernen");
    const topic = (
      await call(learner, "POST", "/v1/community/topics", { areaId: area.id, title: "Kurz", body: "Erster Beitrag" })
    ).json();
    const reply = (
      await call(learner, "POST", `/v1/community/topics/${topic.topic.id}/posts`, { body: "Zweiter Beitrag" })
    ).json().posts[1];
    await call(learner, "DELETE", `/v1/community/posts/${reply.id}`);
    await age(reply.id, 29);
    await sweep();
    expect((await sql()<{ body: string }[]>`select body from community_posts where id = ${reply.id}`)[0]!.body).toBe(
      "Zweiter Beitrag",
    );
    await age(reply.id, 2);
    await sweep();
    expect((await sql()<{ body: string }[]>`select body from community_posts where id = ${reply.id}`)[0]!.body).toBe(
      "",
    );
    expect(await mine(learner)).toEqual([]);
  });
});
