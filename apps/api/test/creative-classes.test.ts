import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeSpace } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  student: AuthResponse,
  manual: AuthResponse,
  outsider: AuthResponse,
  space: CreativeSpace,
  classId: string;
const IP = "198.51.100.40";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PUT" | "PATCH",
  url: string,
  payload?: Record<string, unknown>,
) => ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const base = () => "/v1/creative/spaces/" + space.id;
beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  student = await addUser(ctx.app, owner, "student", IP);
  manual = await addUser(ctx.app, owner, "student", IP);
  outsider = await addUser(ctx.app, owner, "trainer", IP);
  await call(owner, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true });
  const r = await call(trainer, "POST", "/v1/creative/spaces", {
    scope: "organisation",
    kind: "class",
    title: "Linked design class",
  });
  expect(r.statusCode, r.body).toBe(201);
  space = r.json().space;
  const [c] = await ctx.services.sql<
    { id: string }[]
  >`insert into classes(tenant_id,name,created_by) values(${owner.user.tenantId},'Linked source',${trainer.user.id}) returning id`;
  classId = c!.id;
  for (const u of [student, manual])
    await ctx.services
      .sql`insert into class_members(tenant_id,class_id,user_id) values(${owner.user.tenantId},${classId},${u.user.id})`;
  expect((await call(trainer, "POST", base() + "/members", { email: manual.user.email })).statusCode).toBe(201);
  expect((await call(manual, "POST", base() + "/accept")).statusCode).toBe(200);
}, 60000);
afterAll(async () => ctx?.close());
describe("Creative organisation class sources", () => {
  it("only links a trainer's own class and makes its people members at once, without an invitation", async () => {
    const [foreign] = await ctx.services.sql<
      { id: string }[]
    >`insert into classes(tenant_id,name,created_by) values(${owner.user.tenantId},'Other source',${outsider.user.id}) returning id`;
    expect((await call(trainer, "PUT", base() + "/class-source", { classId: foreign!.id })).statusCode).toBe(403);
    const available = await call(trainer, "GET", base() + "/class-source");
    expect(available.json().classes.map((c: { id: string }) => c.id)).toContain(classId);
    expect(available.json().classes.map((c: { id: string }) => c.id)).not.toContain(foreign!.id);
    const synced = await call(trainer, "PUT", base() + "/class-source", { classId });
    // The class decides (ADR 0084): the student is in at once; the manual member stays manual.
    expect(synced.statusCode, synced.body).toBe(200);
    expect(synced.json().invited).toBe(1);
    const mine = await call(student, "GET", base());
    expect(mine.statusCode, mine.body).toBe(200);
    expect(mine.json().space).toMatchObject({ membershipStatus: "active", classId });
    expect((await call(student, "GET", base() + "/artifacts")).statusCode).toBe(200);
    expect((await call(student, "POST", base() + "/accept")).statusCode).toBe(404);
    const ownMembers = mine.json().members;
    expect(ownMembers.find((m: { me: boolean }) => m.me)).toMatchObject({
      source: "class",
      status: "active",
      role: "student",
    });
    const rows = await ctx.services.sql<
      { source: string; status: string; userId: string }[]
    >`select source,status,user_id from creative_members where space_id=${space.id}`;
    expect(rows.find((m) => m.userId === student.user.id)).toMatchObject({ source: "class", status: "active" });
    expect(rows.find((m) => m.userId === manual.user.id)?.source).toBe("manual");
  });
  it("keeps a class to one room: a second room cannot link it", async () => {
    const second = await call(trainer, "POST", "/v1/creative/spaces", {
      scope: "organisation",
      kind: "class",
      title: "Second room",
    });
    expect(second.statusCode, second.body).toBe(201);
    const linked = await call(trainer, "PUT", "/v1/creative/spaces/" + second.json().space.id + "/class-source", {
      classId,
    });
    expect(linked.statusCode, linked.body).toBe(409);
    expect(linked.json().error).toBe("creative_class_room");
    expect((await call(student, "GET", "/v1/creative/spaces/" + second.json().space.id)).statusCode).toBe(404);
  });
  it("revokes inherited access when someone leaves the class and lets them back in without consent when they return", async () => {
    const draft = await call(student, "POST", base() + "/artifacts", {
      title: "Private class study",
      kind: "document",
    });
    expect(draft.statusCode, draft.body).toBe(201);
    await ctx.services
      .sql`delete from class_members where class_id=${classId} and user_id in (${student.user.id},${manual.user.id})`;
    expect((await call(student, "GET", base())).statusCode).toBe(404);
    expect((await call(student, "GET", base() + "/artifacts/" + draft.json().artifact.id)).statusCode).toBe(404);
    expect((await call(manual, "GET", base())).statusCode).toBe(200);
    // Back in the class: back in the room, active, with the draft still theirs.
    await ctx.services
      .sql`insert into class_members(tenant_id,class_id,user_id) values(${owner.user.tenantId},${classId},${student.user.id})`;
    const back = await call(student, "GET", base());
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json().space.membershipStatus).toBe("active");
    expect((await call(student, "GET", base() + "/artifacts/" + draft.json().artifact.id)).statusCode).toBe(200);
    expect((await call(trainer, "PUT", base() + "/class-source", { classId })).json().invited).toBe(0);
  });
  it("does not import external learners of an internal class and revokes inherited memberships when a class is archived or disconnected", async () => {
    const external = await addUser(ctx.app, owner, "student", IP);
    await ctx.services.sql`update users set external=true where id=${external.user.id}`;
    await ctx.services
      .sql`insert into class_members(tenant_id,class_id,user_id) values(${owner.user.tenantId},${classId},${external.user.id})`;
    expect((await call(trainer, "PUT", base() + "/class-source", { classId })).json().invited).toBe(0);
    expect((await call(external, "GET", base())).statusCode).toBe(404);
    expect(
      await ctx.services
        .sql`select id from creative_members where space_id=${space.id} and user_id=${external.user.id} and status<>'revoked'`,
    ).toHaveLength(0);
    await ctx.services.sql`update classes set archived_at=now() where id=${classId}`;
    expect((await call(student, "GET", base())).statusCode).toBe(404);
    expect((await call(manual, "GET", base())).statusCode).toBe(200);
    await ctx.services.sql`update classes set archived_at=null where id=${classId}`;
    expect((await call(student, "GET", base())).statusCode).toBe(404);
    expect((await call(trainer, "PUT", base() + "/class-source", { classId })).json().invited).toBe(1);
    expect((await call(student, "GET", base())).json().space.membershipStatus).toBe("active");
    expect((await call(trainer, "PUT", base() + "/class-source", { classId: null })).statusCode).toBe(200);
    expect((await call(student, "GET", base())).statusCode).toBe(404);
    expect((await call(manual, "GET", base())).statusCode).toBe(200);
  });
});
