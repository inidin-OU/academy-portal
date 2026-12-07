// Classes and their access types, the class room with its members, ways of working per project, dates and the
// work log. One part of the class room tests; kits and the material catalog are in creative-classroom-*.test.ts.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeArtifactDetail, CreativeSpace } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/**
 * The class room tests in creative-classroom*.test.ts (ADR 0084, 0085, 0086): classes with an access type, one
 * Creative Space room per class whose members follow the class, ways of working per project, material kits with each
 * participant's package, the postal address in the profile, dates and the work log.
 */
let ctx: TestContext, owner: AuthResponse & { slug: string }, trainer: AuthResponse;
let a: AuthResponse, b: AuthResponse, c: AuthResponse, late: AuthResponse, external: AuthResponse;
let classId: string, space: CreativeSpace;
const IP = "198.51.100.56";
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const call = (u: AuthResponse, method: Method, url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = (id = space.id) => "/v1/creative/spaces/" + id;
const memberOf = async (u: AuthResponse, id = space.id) =>
  ((await call(u, "GET", base(id))).json().members as { id: string; me: boolean }[]).find((m) => m.me)!.id;

async function newClass(
  name: string,
  access: "internal" | "public" | "private" = "internal",
  courseId: string | null = null,
) {
  const r = await call(trainer, "POST", "/v1/classes", { name, access, courseId });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().class as { id: string; access: string; courseId: string | null };
}
async function addToClass(id: string, users: AuthResponse[], role: "learner" | "teacher" = "learner") {
  const r = await call(trainer, "POST", `/v1/classes/${id}/members`, { userIds: users.map((u) => u.user.id), role });
  expect(r.statusCode, r.body).toBe(200);
}
async function openRoom(id: string) {
  const r = await call(trainer, "POST", `/v1/creative/classes/${id}/space`, {});
  expect(r.statusCode, r.body).toBe(201);
  return r.json().space as CreativeSpace;
}
async function project(workMode: "open" | "closed" | "groups", extra: Record<string, unknown> = {}) {
  const r = await call(trainer, "POST", base() + "/projects", {
    title: `Project ${workMode} ${randomUUID().slice(0, 6)}`,
    workMode,
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(201);
  expect(r.json().project.workMode).toBe(workMode);
  return r.json().project as { id: string; revision: number; title: string; kitVersionId: string | null };
}
async function draft(u: AuthResponse, projectId: string | null, kind = "document") {
  const r = await call(u, "POST", base() + "/artifacts", { title: "Study", kind, projectId });
  expect(r.statusCode, r.body).toBe(201);
  const d = r.json() as CreativeArtifactDetail;
  expect(d.artifact.projectId).toBe(projectId);
  return d;
}
const artifactUrl = (id: string) => base() + "/artifacts/" + id;
const listed = async (u: AuthResponse) =>
  ((await call(u, "GET", base() + "/artifacts")).json().artifacts as { id: string }[]).map((x) => x.id);
const myClasses = async (u: AuthResponse) =>
  ((await call(u, "GET", "/v1/me/classes")).json().classes as { id: string }[]).map((x) => x.id);
const openClasses = async (u: AuthResponse) =>
  ((await call(u, "GET", "/v1/me/classes/open")).json().classes as { id: string }[]).map((x) => x.id);

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  a = await addUser(ctx.app, owner, "student", IP);
  b = await addUser(ctx.app, owner, "student", IP);
  c = await addUser(ctx.app, owner, "student", IP);
  late = await addUser(ctx.app, owner, "student", IP);
  // A learner from the organisation's catalog with a platform account of their own (ADR 0023).
  const session = await operatorSession(ctx, uniqueSlug("learner") + "@classroom.test", IP);
  const joined = await call(session, "POST", `/v1/public/orgs/${owner.slug}/join`);
  expect(joined.statusCode, joined.body).toBe(201);
  external = joined.json() as AuthResponse;
  expect((await call(owner, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true })).statusCode).toBe(
    200,
  );
  classId = (await newClass("Ceramics 1")).id;
  await addToClass(classId, [trainer], "teacher");
  await addToClass(classId, [a, b, c]);
  space = await openRoom(classId);
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

describe("class access", () => {
  it("hides an internal class from an external learner in it", async () => {
    const internal = await newClass("Staff only");
    await addToClass(internal.id, [external, a]);
    expect(await myClasses(external)).not.toContain(internal.id);
    expect((await call(external, "GET", `/v1/me/classes/${internal.id}`)).statusCode).toBe(404);
    expect(await myClasses(a)).toContain(internal.id);
    expect(await openClasses(external)).not.toContain(internal.id);
  });
  it("lists a public class to join and lets learners join it", async () => {
    const open = await newClass("Open studio", "public");
    const hidden = await newClass("Invited only", "private");
    const offered = await openClasses(external);
    expect(offered).toContain(open.id);
    expect(offered).not.toContain(hidden.id);
    expect((await call(external, "POST", `/v1/me/classes/${hidden.id}/join`)).statusCode).toBe(404);
    const joined = await call(external, "POST", `/v1/me/classes/${open.id}/join`);
    expect(joined.statusCode, joined.body).toBe(200);
    expect(await myClasses(external)).toContain(open.id);
    expect(await openClasses(external)).not.toContain(open.id);
  });
  it("joins a class that follows a course by enrolling only, and only public classes follow a course", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Glazing basics");
    const refused = await call(trainer, "POST", "/v1/classes", {
      name: "Glazing (internal)",
      access: "internal",
      courseId: course.id,
    });
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json().error).toBe("class_course_public");
    expect(
      (
        await call(trainer, "POST", "/v1/classes", {
          name: "Glazing (private)",
          access: "private",
          courseId: course.id,
        })
      ).json().error,
    ).toBe("class_course_public");
    const follows = await newClass("Glazing", "public", course.id);
    expect(follows.courseId).toBe(course.id);
    const direct = await call(external, "POST", `/v1/me/classes/${follows.id}/join`);
    expect(direct.statusCode, direct.body).toBe(409);
    expect(direct.json().error).toBe("class_course");
    // An enrolment, whichever way it comes (here an assignment), puts the learner in the class.
    expect(await myClasses(c)).not.toContain(follows.id);
    const assigned = await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [c.user.id] });
    expect(assigned.statusCode, assigned.body).toBe(200);
    expect(await myClasses(c)).toContain(follows.id);
  });
});

describe("the class room", () => {
  it("opens one room per class with everyone in the class as an active member at once", async () => {
    expect(space).toMatchObject({
      classId,
      className: "Ceramics 1",
      defaultWorkMode: "closed",
      myRole: "owner",
      membershipStatus: "active",
    });
    const rows = await ctx.services.sql<{ userId: string; status: string; source: string; role: string }[]>`
      select user_id, status, source, role from creative_members where space_id = ${space.id}`;
    for (const u of [a, b, c])
      expect(rows.find((r) => r.userId === u.user.id)).toMatchObject({
        status: "active",
        source: "class",
        role: "student",
      });
    // The teacher who opened it owns it; the class does not turn that into a class membership.
    expect(rows.find((r) => r.userId === trainer.user.id)).toMatchObject({
      status: "active",
      source: "manual",
      role: "owner",
    });
    const seen = await call(a, "GET", base());
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.json().space).toMatchObject({ membershipStatus: "active", classId });
    expect(seen.json().members.find((m: { me: boolean }) => m.me)).toMatchObject({ source: "class", status: "active" });
    const again = await call(trainer, "POST", `/v1/creative/classes/${classId}/space`, {});
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().error).toBe("creative_class_room");
    expect((await call(a, "GET", `/v1/me/classes/${classId}`)).json().class.creativeSpaceId).toBe(space.id);
  });
  it("brings in people who join the class later, and external learners of public classes only", async () => {
    const evening = await newClass("Evening studio", "public");
    await addToClass(evening.id, [trainer], "teacher");
    await addToClass(evening.id, [a]);
    const room = await openRoom(evening.id);
    expect((await call(external, "GET", base(room.id))).statusCode).toBe(404);
    expect((await call(external, "POST", `/v1/me/classes/${evening.id}/join`)).statusCode).toBe(200);
    const ext = await call(external, "GET", base(room.id));
    expect(ext.statusCode, ext.body).toBe(200);
    expect(ext.json().space).toMatchObject({ membershipStatus: "active", myRole: "student" });
    expect((await call(late, "GET", base(room.id))).statusCode).toBe(404);
    await addToClass(evening.id, [late]);
    const later = await call(late, "GET", base(room.id));
    expect(later.statusCode, later.body).toBe(200);
    expect(later.json().space.membershipStatus).toBe("active");

    const day = await newClass("Day studio");
    await addToClass(day.id, [trainer], "teacher");
    await addToClass(day.id, [b, external]);
    const internalRoom = await openRoom(day.id);
    expect((await call(b, "GET", base(internalRoom.id))).statusCode).toBe(200);
    expect((await call(external, "GET", base(internalRoom.id))).statusCode).toBe(404);
    expect(
      await ctx.services
        .sql`select id from creative_members where space_id = ${internalRoom.id} and user_id = ${external.user.id} and status <> 'revoked'`,
    ).toHaveLength(0);
  });
});

describe("ways of working", () => {
  it("keeps work outside a project private to its author", async () => {
    const d = await draft(a, null);
    for (const u of [b, trainer]) expect((await call(u, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(404);
    expect(await listed(b)).not.toContain(d.artifact.id);
  });
  it("closed: only the author and the trainers see the work; only they comment on it", async () => {
    const p = await project("closed");
    const d = await draft(a, p.id);
    expect((await call(b, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(404);
    expect(await listed(b)).not.toContain(d.artifact.id);
    expect((await call(trainer, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(200);
    expect(await listed(trainer)).toContain(d.artifact.id);
    const v = await call(a, "POST", artifactUrl(d.artifact.id) + "/versions", { revision: d.artifact.revision });
    expect(v.statusCode, v.body).toBe(201);
    const versionId = v.json().version.id as string;
    const comment = await call(trainer, "POST", base() + "/reviews/" + versionId + "/feedback", {
      body: "Strong form; check the base.",
    });
    expect(comment.statusCode, comment.body).toBe(201);
    expect((await call(b, "POST", base() + "/reviews/" + versionId + "/feedback", { body: "Nice" })).statusCode).toBe(
      404,
    );
    expect((await call(b, "GET", base() + "/reviews/" + versionId)).statusCode).toBe(404);
  });
  it("open: everyone in the room reads and comments, but edits only what is shared for editing", async () => {
    const p = await project("open");
    const d = await draft(a, p.id);
    expect((await call(b, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(200);
    expect(await listed(b)).toContain(d.artifact.id);
    expect(
      (
        await call(b, "PATCH", artifactUrl(d.artifact.id), {
          revision: d.artifact.revision,
          content: { text: "Mine now" },
        })
      ).statusCode,
    ).toBe(403);
    const v = await call(a, "POST", artifactUrl(d.artifact.id) + "/versions", { revision: d.artifact.revision });
    expect(v.statusCode, v.body).toBe(201);
    const comment = await call(b, "POST", base() + "/reviews/" + v.json().version.id + "/feedback", {
      body: "I like the glaze.",
    });
    expect(comment.statusCode, comment.body).toBe(201);
  });
  it("groups: the author's group reads and edits, other groups see nothing", async () => {
    const p = await project("groups");
    const [ma, mb, mc] = [await memberOf(a), await memberOf(b), await memberOf(c)];
    const groupsUrl = base() + "/projects/" + p.id + "/groups";
    expect((await call(a, "PUT", groupsUrl, { groups: [{ name: "Mine", memberIds: [ma] }] })).statusCode).toBe(403);
    const set = await call(trainer, "PUT", groupsUrl, {
      groups: [
        { name: "Team 1", memberIds: [ma, mb] },
        { name: "Team 2", memberIds: [mc] },
      ],
    });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().groups).toHaveLength(2);
    expect((await call(c, "GET", groupsUrl)).json().groups).toHaveLength(2);
    const d = await draft(a, p.id);
    expect((await call(b, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(200);
    const edited = await call(b, "PATCH", artifactUrl(d.artifact.id), {
      revision: d.artifact.revision,
      content: { text: "Our shared plan" },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json().content).toEqual({ text: "Our shared plan" });
    expect((await call(c, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(404);
    expect(await listed(c)).not.toContain(d.artifact.id);
  });
  it("a walkthrough (galleryOpen) shows a closed project's work to everyone", async () => {
    const p = await project("closed");
    const d = await draft(a, p.id);
    expect((await call(b, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(404);
    const patched = await call(trainer, "PATCH", base() + "/projects/" + p.id, {
      title: p.title,
      briefing: "",
      dueAt: null,
      revision: p.revision,
      archived: false,
      galleryOpen: true,
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().project).toMatchObject({ galleryOpen: true, workMode: "closed" });
    for (const u of [b, c]) expect((await call(u, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(200);
    expect(
      (await call(b, "PATCH", artifactUrl(d.artifact.id), { revision: d.artifact.revision, content: { text: "No" } }))
        .statusCode,
    ).toBe(403);
  });
  it("what the trainer makes for a closed project every student reads, and edits once the trainer allows it", async () => {
    const p = await project("closed");
    const d = await draft(trainer, p.id);
    for (const u of [a, b, c]) expect((await call(u, "GET", artifactUrl(d.artifact.id))).statusCode).toBe(200);
    expect(
      (
        await call(b, "PATCH", artifactUrl(d.artifact.id), {
          revision: d.artifact.revision,
          content: { text: "Too early" },
        })
      ).statusCode,
    ).toBe(403);
    const shared = await call(trainer, "PUT", artifactUrl(d.artifact.id) + "/sharing", {
      revision: d.artifact.revision,
      visibility: "space",
      spaceRole: "editor",
    });
    expect(shared.statusCode, shared.body).toBe(200);
    const edited = await call(b, "PATCH", artifactUrl(d.artifact.id), {
      revision: shared.json().artifact.revision,
      content: { text: "Our board" },
    });
    expect(edited.statusCode, edited.body).toBe(200);
  });
});

describe("dates in the room", () => {
  it("lets the trainer plan dates and the students read them", async () => {
    const url = base() + "/dates";
    const date = {
      kind: "consultation",
      title: "Desk crit",
      startsAt: "2030-03-01T09:00:00.000Z",
      endsAt: "2030-03-01T10:00:00.000Z",
      link: "https://meet.example.com/crit",
    };
    expect((await call(trainer, "POST", url, { ...date, endsAt: "2030-03-01T08:00:00.000Z" })).json().error).toBe(
      "creative_date_order",
    );
    const created = await call(trainer, "POST", url, date);
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().date.id as string;
    expect(created.json().date).toMatchObject({ title: "Desk crit", startsAt: date.startsAt, link: date.link });
    const updated = await call(trainer, "PUT", url + "/" + id, {
      kind: "walkthrough",
      title: "Gallery walk",
      startsAt: "2030-03-02T09:00:00.000Z",
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().date).toMatchObject({ kind: "walkthrough", title: "Gallery walk", endsAt: null });
    const listedDates = await call(a, "GET", url);
    expect(listedDates.statusCode, listedDates.body).toBe(200);
    expect(listedDates.json().dates.map((d: { id: string }) => d.id)).toContain(id);
    expect((await call(a, "POST", url, date)).statusCode).toBe(403);
    expect((await call(a, "PUT", url + "/" + id, date)).statusCode).toBe(403);
    expect((await call(a, "DELETE", url + "/" + id)).statusCode).toBe(403);
    expect((await call(trainer, "DELETE", url + "/" + id)).statusCode).toBe(200);
    expect((await call(a, "GET", url)).json().dates.map((d: { id: string }) => d.id)).not.toContain(id);
  });
});

describe("the work log", () => {
  const upload = (u: AuthResponse, artifactId: string, revision: number, name: string) =>
    ctx.app.inject({
      method: "POST",
      url: artifactUrl(artifactId) + "/assets",
      remoteAddress: IP,
      headers: {
        ...bearer(u.token),
        "content-type": "application/octet-stream",
        "x-file-name": name,
        "x-file-size": "5",
        "x-creative-revision": String(revision),
      },
      payload: Buffer.from("photo"),
    });
  const entry = (assetIds: string[] = []) => ({
    id: randomUUID(),
    at: new Date().toISOString(),
    text: "Wedged the clay, first pinch pot.",
    assetIds,
    materials: [0],
  });
  it("accepts entries with and without photos of the same draft and refuses photos of another", async () => {
    const log = await draft(a, null, "protocol");
    expect(log.artifact.kind).toBe("protocol");
    expect(log.content).toEqual({ entries: [] });
    const plain = await call(a, "PATCH", artifactUrl(log.artifact.id), {
      revision: log.artifact.revision,
      content: { entries: [entry()] },
    });
    expect(plain.statusCode, plain.body).toBe(200);
    const photo = await upload(a, log.artifact.id, plain.json().artifact.revision, "pot.jpg");
    expect(photo.statusCode, photo.body).toBe(201);
    const assetId = photo.json().assets[0].id as string;
    let revision = photo.json().artifact.revision as number;
    const withPhoto = await call(a, "PATCH", artifactUrl(log.artifact.id), {
      revision,
      content: { entries: [entry(), entry([assetId])] },
    });
    expect(withPhoto.statusCode, withPhoto.body).toBe(200);
    revision = withPhoto.json().artifact.revision;
    const other = await draft(a, null);
    const foreign = await upload(a, other.artifact.id, other.artifact.revision, "other.jpg");
    expect(foreign.statusCode, foreign.body).toBe(201);
    for (const id of [foreign.json().assets[0].id as string, randomUUID()]) {
      const refused = await call(a, "PATCH", artifactUrl(log.artifact.id), {
        revision,
        content: { entries: [entry([id])] },
      });
      expect(refused.statusCode, refused.body).toBe(400);
      expect(refused.json().error).toBe("creative_protocol_photo");
    }
  });
});
