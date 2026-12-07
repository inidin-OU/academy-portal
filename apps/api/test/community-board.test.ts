import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityBoard, CommunityTopic } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  operatorSession,
  signup,
  uniqueSlug,
  withSecondStep,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext,
  admin: AuthResponse,
  member: AuthResponse,
  member2: AuthResponse & { accountId: string },
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  learner: AuthResponse,
  outsider: AuthResponse;
let other: AuthResponse & { slug: string },
  otherLearner: AuthResponse,
  classId = "";
const IP = "198.51.100.51";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload }),
  });
const board = async (u: AuthResponse) => (await call(u, "GET", "/v1/community")).json() as CommunityBoard;
const areaIds = async (u: AuthResponse) => (await board(u)).areas.map((a) => a.id);
const general = async (u: AuthResponse, title: string) =>
  (await board(u)).areas.find((a) => a.kind === "general" && a.title === title)!;

beforeAll(async () => {
  ctx = await createTestApp();
  // A named moderator of the general areas, as the console appoints one (ADR 0450): the platform's team has no portal account.
  const modEmail = uniqueSlug("mod") + "@community.test";
  admin = await operatorSession(ctx, modEmail, IP);
  const [mod] = await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${modEmail}`;
  await ctx.services.sql`insert into community_moderators (account_id) values (${mod!.id})`;
  // Moderating needs a second step (ADR 0450): without it the role does nothing.
  expect((await general(admin, "Ankündigungen")).canModerate).toBe(false);
  await withSecondStep(ctx, mod!.id);
  member = await operatorSession(ctx, uniqueSlug("board") + "@community.test", IP);
  const email2 = uniqueSlug("board2") + "@community.test";
  member2 = {
    ...(await operatorSession(ctx, email2, IP)),
    accountId: (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email2}`)[0]!.id,
  };
  owner = await signup(ctx.app);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  learner = await addUser(ctx.app, owner, "student", IP);
  outsider = await addUser(ctx.app, owner, "student", IP);
  other = await signup(ctx.app);
  otherLearner = await addUser(ctx.app, other, "student", IP);
  classId = (await call(trainer, "POST", "/v1/classes", { name: "Typografie" })).json().class.id;
  await call(trainer, "POST", `/v1/classes/${classId}/members`, { userIds: [trainer.user.id], role: "teacher" });
  await call(trainer, "POST", `/v1/classes/${classId}/members`, { userIds: [learner.user.id], role: "learner" });
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

describe("community board: who sees which area", () => {
  it("opens the public areas to platform accounts only, never to an organisation's accounts", async () => {
    for (const u of [admin, member, member2])
      expect((await board(u)).areas.some((a) => a.kind === "general" && a.title === "Fragen zum Lernen")).toBe(true);
    for (const u of [owner, trainer, learner, otherLearner])
      expect((await board(u)).areas.some((a) => a.kind === "general")).toBe(false);
    // An organisation's account can neither read nor write there: not by area, topic, answer or search.
    const q = await general(member, "Fragen zum Lernen");
    expect((await call(learner, "GET", `/v1/community/topics?area=${q.id}`)).statusCode).toBe(404);
    expect(
      (await call(owner, "POST", "/v1/community/topics", { areaId: q.id, title: "Von der Organisation", body: "x" }))
        .statusCode,
    ).toBe(404);
    const open = (
      await call(member, "POST", "/v1/community/topics", {
        areaId: q.id,
        title: "Offen für alle Lernenden",
        body: "Hallo",
      })
    ).json() as CommunityTopic;
    expect((await call(member2, "GET", `/v1/community/topics/${open.topic.id}`)).statusCode).toBe(200);
    expect((await call(learner, "GET", `/v1/community/topics/${open.topic.id}`)).statusCode).toBe(404);
    expect(
      (await call(learner, "POST", `/v1/community/topics/${open.topic.id}/posts`, { body: "Ich auch" })).statusCode,
    ).toBe(404);
    expect(
      (await call(owner, "GET", `/v1/community/topics?q=${encodeURIComponent("Offen für alle")}`)).json().topics,
    ).toHaveLength(0);
    const news = await general(member, "Ankündigungen");
    expect(news).toMatchObject({ moderatorsPost: true, canPost: false, canModerate: false });
    expect(
      (await call(member, "POST", "/v1/community/topics", { areaId: news.id, title: "Hi", body: "x" })).json().error,
    ).toBe("community_moderators_post");
    expect((await general(admin, "Ankündigungen")).canModerate).toBe(true);
    // The general areas themselves are the console's: nobody makes or changes them here.
    expect(
      (await call(admin, "POST", "/v1/community/areas", { kind: "general", title: uniqueSlug("Nope") })).statusCode,
    ).toBe(403);
    expect((await call(admin, "PATCH", `/v1/community/areas/${news.id}`, { title: "Nope" })).statusCode).toBe(403);
  });

  it("keeps organisation areas inside their organisation, away from other organisations and the platform's learners", async () => {
    expect(
      (await call(learner, "POST", "/v1/community/areas", { kind: "organisation", title: "Intern" })).statusCode,
    ).toBe(403);
    const created = await call(owner, "POST", "/v1/community/areas", { kind: "organisation", title: "Intern" });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().area.id as string;
    expect(await areaIds(learner)).toContain(id);
    for (const u of [member, otherLearner, admin]) expect(await areaIds(u)).not.toContain(id);
    expect((await call(otherLearner, "GET", `/v1/community/topics?area=${id}`)).statusCode).toBe(404);
    const t = (
      await call(learner, "POST", "/v1/community/topics", { areaId: id, title: "Kantine", body: "Was gibt es heute?" })
    ).json() as CommunityTopic;
    expect((await call(otherLearner, "GET", `/v1/community/topics/${t.topic.id}`)).statusCode).toBe(404);
    expect((await call(otherLearner, "GET", "/v1/community/topics?q=Kantine")).json().topics).toHaveLength(0);
    for (const u of [member, admin]) {
      expect((await call(u, "GET", `/v1/community/topics/${t.topic.id}`)).statusCode).toBe(404);
      expect((await call(u, "GET", "/v1/community/topics?q=Kantine")).json().topics).toHaveLength(0);
    }
  });

  it("gives a class its own area: its trainer makes it, only its members see it, leaving takes it away", async () => {
    expect((await board(trainer)).manage.classes.map((c) => c.id)).toContain(classId);
    expect(
      (await call(learner, "POST", "/v1/community/areas", { kind: "class", classId, title: "Typografie" })).statusCode,
    ).toBe(403);
    const r = await call(trainer, "POST", "/v1/community/areas", { kind: "class", classId, title: "Typografie" });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().area.id as string;
    expect(
      (await call(trainer, "POST", "/v1/community/areas", { kind: "class", classId, title: "Again" })).json().error,
    ).toBe("community_area_exists");
    expect(await areaIds(learner)).toContain(id);
    for (const u of [outsider, owner, member]) expect(await areaIds(u)).not.toContain(id);
    expect((await board(trainer)).areas.find((a) => a.id === id)!.canModerate).toBe(true);
    await ctx.services.sql`delete from class_members where class_id = ${classId} and user_id = ${learner.user.id}`;
    expect(await areaIds(learner)).not.toContain(id);
    await ctx.services
      .sql`insert into class_members (tenant_id, class_id, user_id) values (${learner.user.tenantId}, ${classId}, ${learner.user.id})`;
  });
});

describe("community board: writing and moderating", () => {
  it("answers, marks helpful, picks a solution, edits and deletes", async () => {
    const area = await general(member, "Fragen zum Lernen");
    const t = (
      await call(member, "POST", "/v1/community/topics", {
        areaId: area.id,
        title: "Wie lerne ich Kerning?",
        body: "Tipps?",
      })
    ).json() as CommunityTopic;
    let v = (
      await call(member2, "POST", `/v1/community/topics/${t.topic.id}/posts`, {
        body: "Mit **Übung**.",
        replyTo: t.posts[0]!.id,
      })
    ).json() as CommunityTopic;
    const answer = v.posts[1]!;
    expect(answer.replyTo?.excerpt).toBe("Tipps?");
    expect((await call(member2, "POST", `/v1/community/posts/${answer.id}/like`)).json().error).toBe(
      "community_like_own",
    );
    v = (await call(member, "POST", `/v1/community/posts/${answer.id}/like`)).json();
    expect(v.posts[1]).toMatchObject({ likes: 1, liked: true });
    expect(
      (await call(member2, "PATCH", `/v1/community/topics/${t.topic.id}`, { solutionId: answer.id })).statusCode,
    ).toBe(403);
    v = (await call(member, "PATCH", `/v1/community/topics/${t.topic.id}`, { solutionId: answer.id })).json();
    expect(v.topic.solved).toBe(true);
    expect((await call(member, "PATCH", `/v1/community/topics/${t.topic.id}`, { pinned: true })).statusCode).toBe(403);
    expect((await call(member, "PATCH", `/v1/community/posts/${answer.id}`, { body: "Nicht meins" })).statusCode).toBe(
      403,
    );
    v = (await call(member2, "PATCH", `/v1/community/posts/${answer.id}`, { body: "Mit viel Übung." })).json();
    expect(v.posts[1]).toMatchObject({ body: "Mit viel Übung.", edited: true });
    v = (await call(member2, "DELETE", `/v1/community/posts/${answer.id}`)).json();
    expect(v.posts[1]).toMatchObject({ deleted: true, body: "" });
    expect(v.topic.solved).toBe(false);
  });

  it("tracks what is unread", async () => {
    const area = await general(member, "Lerngruppen");
    const t = (
      await call(member, "POST", "/v1/community/topics", { areaId: area.id, title: "Wer lernt mit?", body: "Abends" })
    ).json() as CommunityTopic;
    const unread = async (u: AuthResponse) =>
      (await call(u, "GET", `/v1/community/topics?area=${area.id}`))
        .json()
        .topics.find((x: { id: string }) => x.id === t.topic.id).unread;
    expect(await unread(member)).toBe(false);
    expect(await unread(member2)).toBe(true);
    await call(member2, "GET", `/v1/community/topics/${t.topic.id}`);
    expect(await unread(member2)).toBe(false);
    await call(member, "POST", `/v1/community/topics/${t.topic.id}/posts`, { body: "Noch jemand?" });
    expect(await unread(member2)).toBe(true);
  });

  it("closes, mutes and settles reports in the area's own moderation", async () => {
    const area = await general(member, "Design und Kreativität");
    const t = (
      await call(member2, "POST", "/v1/community/topics", { areaId: area.id, title: "Spam", body: "Kauf hier!" })
    ).json() as CommunityTopic;
    const post = t.posts[0]!;
    expect((await call(member2, "POST", `/v1/community/posts/${post.id}/report`, { reason: "x" })).statusCode).toBe(
      400,
    );
    expect(
      (await call(member, "POST", `/v1/community/posts/${post.id}/report`, { reason: "Werbung" })).statusCode,
    ).toBe(201);
    expect((await call(member, "GET", "/v1/community/reports")).json().reports).toHaveLength(0);
    const reports = (await call(admin, "GET", "/v1/community/reports")).json().reports as {
      id: string;
      postId: string;
    }[];
    const mine = reports.find((r) => r.postId === post.id)!;
    expect(mine).toBeTruthy();
    expect(
      (
        await call(admin, "POST", `/v1/community/reports/${mine.id}/resolve`, {
          outcome: "hidden",
          facts: "Off-topic in this area.",
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(member, "GET", `/v1/community/topics/${t.topic.id}`)).json().posts[0]).toMatchObject({
      hidden: true,
      body: "",
    });
    expect((await call(member2, "GET", `/v1/community/topics/${t.topic.id}`)).json().posts[0]).toMatchObject({
      hidden: true,
      body: "Kauf hier!",
    });
    const authorId = (await call(admin, "GET", `/v1/community/topics/${t.topic.id}`)).json().posts[0].author
      .id as string;
    expect(
      (
        await call(admin, "POST", `/v1/community/areas/${area.id}/mutes`, {
          accountId: authorId,
          days: 3,
          reason: "Werbung",
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await call(member2, "POST", `/v1/community/topics/${t.topic.id}/posts`, { body: "Noch mehr" })).json().error,
    ).toBe("community_muted");
    expect((await general(member2, "Design und Kreativität")).mutedUntil).toBeTruthy();
    await call(admin, "PATCH", `/v1/community/topics/${t.topic.id}`, { closed: true });
    expect((await call(member, "POST", `/v1/community/topics/${t.topic.id}/posts`, { body: "Zu?" })).json().error).toBe(
      "community_closed",
    );
    expect(
      (await call(admin, "POST", `/v1/community/topics/${t.topic.id}/posts`, { body: "Geschlossen." })).statusCode,
    ).toBe(201);
  });

  it("archives an area to read-only and hides it from those who don't moderate it", async () => {
    // The console makes and archives general areas with its own role (ADR 0450).
    const [created] = await ctx.services.sql<{ id: string }[]>`
      insert into community_areas (kind, title, description, position) values ('general', ${uniqueSlug("Archiv")}, '', 99) returning id`;
    await call(member, "POST", "/v1/community/topics", { areaId: created!.id, title: "Alt", body: "x" });
    await ctx.services.sql`update community_areas set archived = true where id = ${created!.id}`;
    expect(await areaIds(member)).not.toContain(created!.id);
    expect((await board(admin)).areas.find((a) => a.id === created!.id)!.archived).toBe(true);
    expect((await call(member, "PATCH", `/v1/community/areas/${created!.id}`, { archived: false })).statusCode).toBe(
      404,
    );
  });
});

describe("community board: rich posts, pictures and attachments", () => {
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4QAAAABJRU5ErkJggg==",
    "base64",
  );
  const upload = (u: AuthResponse, area: string, bytes: Buffer, name: string, type: string) =>
    ctx.app.inject({
      method: "POST",
      url: `/v1/community/areas/${area}/files`,
      remoteAddress: IP,
      payload: bytes,
      headers: {
        ...bearer(u.token),
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(name),
        "x-file-size": String(bytes.length),
        "x-file-type": type,
      },
    });
  const doc = (fileId?: string) => ({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Moodboard" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Seht euch das an ", marks: [{ type: "bold" }] },
          { type: "text", text: "hier", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
          { type: "text", text: " 🎨" },
        ],
      },
      { type: "script", content: [{ type: "text", text: "nope" }] },
      ...(fileId
        ? [{ type: "communityImage", attrs: { fileId, alt: "Board", src: "https://tracker.example/x.png" } }]
        : []),
    ],
  });

  it("keeps a checked document, its pictures and files, and serves them only to who may see the post", async () => {
    const area = await general(member, "Projekte zeigen");
    const up = await upload(member, area.id, PNG, "board.png", "image/png");
    expect(up.statusCode, up.body).toBe(201);
    const file = up.json().file;
    expect(file).toMatchObject({ image: true, mime: "image/png", bytes: PNG.length });
    const pdf = await upload(member, area.id, Buffer.from("%PDF-1.4 test"), "brief.pdf", "application/pdf");
    expect(pdf.statusCode, pdf.body).toBe(201);
    // Before it is sent the upload is its uploader's alone.
    expect((await call(member2, "GET", `/v1/community/files/${file.id}`)).statusCode).toBe(404);
    expect(
      (
        await call(member, "POST", "/v1/community/topics", {
          areaId: area.id,
          title: "Ohne Datei",
          doc: doc(file.id),
          files: [],
        })
      ).json().error,
    ).toBe("community_file_missing");
    const r = await call(member, "POST", "/v1/community/topics", {
      areaId: area.id,
      title: "Mein Moodboard",
      doc: doc(file.id),
      files: [file.id, pdf.json().file.id],
    });
    expect(r.statusCode, r.body).toBe(201);
    const first = (r.json() as CommunityTopic).posts[0]!;
    expect(first.format).toBe("rich");
    const text = JSON.stringify(first.doc);
    expect(text).not.toContain("javascript:");
    expect(text).not.toContain("script");
    expect(text).not.toContain("tracker.example");
    expect(text).toContain('"level":2');
    expect(first.body).toContain("Moodboard");
    expect(first.files.map((f) => f.filename).sort()).toEqual(["board.png", "brief.pdf"]);
    const seen = await call(member2, "GET", `/v1/community/files/${file.id}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.headers["content-type"]).toContain("image/png");
    expect(seen.headers["content-disposition"]).toContain("inline");
    expect(
      (await call(member2, "GET", `/v1/community/files/${pdf.json().file.id}`)).headers["content-disposition"],
    ).toContain("attachment");
    // Search finds the plain text of a rich post.
    expect(
      (await call(member2, "GET", "/v1/community/topics?q=Moodboard"))
        .json()
        .topics.some((x: { id: string }) => x.id === r.json().topic.id),
    ).toBe(true);
    // A deleted post takes its files along.
    await call(member, "DELETE", `/v1/community/posts/${first.id}`);
    expect((await call(member, "GET", `/v1/community/files/${file.id}`)).statusCode).toBe(404);
  });

  it("refuses a picture that isn't one, and keeps files of closed areas inside them", async () => {
    const area = await general(member, "Projekte zeigen");
    expect((await upload(member, area.id, Buffer.from("not a png"), "x.png", "image/png")).json().error).toBe(
      "community_upload_type",
    );
    const intern = (
      await call(owner, "POST", "/v1/community/areas", { kind: "organisation", title: "Bilder intern" })
    ).json().area.id as string;
    const f = (await upload(learner, intern, PNG, "intern.png", "image/png")).json().file;
    const t = await call(learner, "POST", "/v1/community/topics", {
      areaId: intern,
      title: "Intern",
      doc: doc(f.id),
      files: [f.id],
    });
    expect(t.statusCode, t.body).toBe(201);
    expect((await call(trainer, "GET", `/v1/community/files/${f.id}`)).statusCode).toBe(200);
    expect((await call(otherLearner, "GET", `/v1/community/files/${f.id}`)).statusCode).toBe(404);
    expect((await upload(otherLearner, intern, PNG, "x.png", "image/png")).statusCode).toBe(404);
  });

  it("shows profile pictures inside an organisation, and in the public areas only where they are public", async () => {
    await ctx.services
      .sql`update users set avatar_key = ${"avatars/test/" + learner.user.id + "/a.png"}, avatar_public = false where id = ${learner.user.id}`;
    const intern = (await board(learner)).areas.find((a) => a.kind === "organisation")!;
    const inside = (
      await call(learner, "POST", "/v1/community/topics", { areaId: intern.id, title: "Mit Bild", body: "Hallo" })
    ).json() as CommunityTopic;
    expect(inside.posts[0]!.author.avatarUrl).toContain("/v1/avatars/test/");
    // An open learner's picture lives on their learner record with an organisation they booked from.
    await ctx.services
      .sql`insert into users (tenant_id, email, name, roles, external, account_id, avatar_key, avatar_public)
      values (${owner.user.tenantId}, ${member2.user.email}, 'Otto', '{student}', true, ${member2.accountId}, ${"avatars/test/" + member2.accountId + "/a.png"}, false)`;
    const open = await general(member2, "Lerngruppen");
    const outside = (
      await call(member2, "POST", "/v1/community/topics", { areaId: open.id, title: "Ohne Bild", body: "Hallo" })
    ).json() as CommunityTopic;
    expect(outside.posts[0]!.author.avatarUrl).toBeNull();
    await ctx.services.sql`update users set avatar_public = true where account_id = ${member2.accountId}`;
    expect(
      ((await call(member, "GET", `/v1/community/topics/${outside.topic.id}`)).json() as CommunityTopic).posts[0]!
        .author.avatarUrl,
    ).toContain("/v1/avatars/test/");
  });
});
