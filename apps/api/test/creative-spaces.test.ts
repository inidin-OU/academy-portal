import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeSpace } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { creativeActor, withCreative } from "../src/modules/creative/access.js";
import type { Claims } from "../src/auth/plugin.js";

// A dedicated TEST-NET address keeps these real fixture logins out of unrelated suites' IP budget.
const FIXTURE_IP = "198.51.100.38";
let ctx: TestContext;
let admin: ConsoleStandIn;
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
});
afterAll(async () => ctx?.close());
const call = (
  user: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
) => ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload === undefined ? {} : { payload }) });
const learner = () => operatorSession(ctx, `${uniqueSlug("creative")}@platform.test`, FIXTURE_IP);
async function platformOn() {
  expect((await admin.creative(true)).statusCode).toBe(200);
}
async function make(user: AuthResponse, scope = "platform", kind = "personal") {
  const r = await call(user, "POST", "/v1/creative/spaces", { scope, kind, title: "Design studio" });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().space as CreativeSpace;
}

describe("Creative Space scope and membership", () => {
  it("starts disabled and leaves the platform's settings to the console", async () => {
    const student = await learner();
    expect((await call(student, "GET", "/v1/creative/access?scope=platform")).json()).toMatchObject({
      enabled: false,
      canManage: false,
      canParticipate: true,
    });
    expect(
      (await call(student, "POST", "/v1/creative/spaces", { scope: "platform", title: "Not enabled" })).statusCode,
    ).toBe(403);
    expect((await call(student, "PUT", "/v1/creative/settings", { scope: "platform", enabled: true })).statusCode).toBe(
      403,
    );
    await platformOn();
    // Nobody in the portal manages the platform's Creative Space (ADR 0450).
    expect((await call(student, "GET", "/v1/creative/access?scope=platform")).json()).toMatchObject({
      enabled: true,
      canManage: false,
    });
    expect((await call(student, "GET", "/v1/creative/trainers")).statusCode).toBe(404);
    const room = await make(student);
    expect(room).toMatchObject({
      scope: "platform",
      tenantId: null,
      myRole: "owner",
      membershipStatus: "active",
      memberCount: 1,
    });
  });

  it("requires invitation acceptance and denies member management to students", async () => {
    const owner = await learner(),
      student = await learner(),
      outsider = await learner();
    const room = await make(owner, "platform", "group");
    const url = `/v1/creative/spaces/${room.id}`;
    expect((await call(owner, "POST", `${url}/members`, { email: student.user.email })).statusCode).toBe(201);
    const invitation = await call(student, "GET", url);
    expect(invitation.headers["cache-control"]).toBe("private, no-store");
    expect(invitation.json()).toMatchObject({ space: { membershipStatus: "invited" }, members: [] });
    expect((await call(student, "PATCH", url, { title: "Changed" })).statusCode).toBe(404);
    const invitedActor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    const nullable = await withCreative(
      ctx.services.sql,
      invitedActor,
      (tx) => tx`select creative_member_role(${room.id},null) as role`,
    );
    expect(nullable[0]!.role).toBeNull();
    expect((await call(outsider, "GET", url)).statusCode).toBe(404);
    expect((await call(student, "POST", `${url}/accept`)).statusCode).toBe(200);
    expect((await call(student, "POST", `${url}/accept`)).statusCode).toBe(404);
    const detail = (await call(student, "GET", url)).json();
    expect(detail.space.memberCount).toBe(2);
    expect(detail.members.filter((m: { me: boolean }) => m.me)).toHaveLength(1);
    expect((await call(student, "POST", `${url}/members`, { email: outsider.user.email })).statusCode).toBe(403);
    expect((await call(student, "PATCH", url, { status: "archived" })).statusCode).toBe(403);
    const member = detail.members.find((m: { me: boolean }) => m.me);
    expect(
      (await call(owner, "PATCH", `${url}/members/${member.id}`, { role: "student", active: false })).statusCode,
    ).toBe(200);
    expect((await call(student, "GET", url)).statusCode).toBe(404);
    expect((await call(student, "GET", "/v1/creative/spaces?scope=platform")).json().spaces).toHaveLength(0);
    expect((await call(owner, "POST", `${url}/members`, { email: student.user.email })).statusCode).toBe(201);
    expect((await call(student, "GET", url)).json().space.membershipStatus).toBe("invited");
  });

  it("keeps same-email organisation and platform accounts independent", async () => {
    const org = await signup(ctx.app);
    const student = await operatorSession(ctx, org.user.email, FIXTURE_IP);
    expect((await call(org, "GET", "/v1/creative/access?scope=platform")).statusCode).toBe(403);
    expect((await call(org, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true })).statusCode).toBe(
      200,
    );
    const platformSpace = await make(student),
      orgSpace = await make(org, "organisation", "class");
    expect((await call(org, "GET", `/v1/creative/spaces/${platformSpace.id}`)).statusCode).toBe(404);
    expect((await call(student, "GET", `/v1/creative/spaces/${orgSpace.id}`)).statusCode).toBe(404);
    expect((await call(student, "GET", "/v1/creative/access?scope=organisation")).statusCode).toBe(403);
  });

  it("denies other administrators and enforces organisation isolation in RLS and member identity constraints", async () => {
    const org = await signup(ctx.app),
      otherOrg = await signup(ctx.app);
    const trainer = await addUser(ctx.app, org, "trainer"),
      localAdmin = await addUser(ctx.app, org, "org_admin");
    await call(org, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true });
    const room = await make(trainer, "organisation", "class");
    for (const outsider of [org, otherOrg, localAdmin]) {
      expect((await call(outsider, "GET", `/v1/creative/spaces/${room.id}`)).statusCode).toBe(404);
      const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(outsider.token));
      const rows = await withCreative(
        ctx.services.sql,
        actor,
        (tx) => tx`select id from creative_spaces where id = ${room.id}`,
      );
      expect(rows).toHaveLength(0);
    }
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(trainer.token));
    await expect(
      withCreative(
        ctx.services.sql,
        actor,
        (tx) => tx`insert into creative_members(space_id, user_id, role)
      values (${room.id}, ${otherOrg.user.id}, 'student')`,
      ),
    ).rejects.toMatchObject({ code: "AC003" });
    expect(
      (await call(trainer, "POST", `/v1/creative/spaces/${room.id}/members`, { email: otherOrg.user.email }))
        .statusCode,
    ).toBe(404);
    const detail = (await call(trainer, "GET", `/v1/creative/spaces/${room.id}`)).json();
    expect(
      (
        await call(trainer, "PATCH", `/v1/creative/spaces/${room.id}/members/${detail.members[0].id}`, {
          role: "student",
          active: false,
        })
      ).statusCode,
    ).toBe(409);
  });

  it("requires an explicit trainer designation for platform classes and trainer invitations", async () => {
    const owner = await learner(),
      student = await learner(),
      trainer = await learner();
    expect(
      (await call(owner, "POST", "/v1/creative/spaces", { scope: "platform", kind: "class", title: "Not qualified" }))
        .statusCode,
    ).toBe(403);

    // A designation without a second step lets nobody teach (ADR 0450).
    await ctx.services
      .sql`insert into creative_trainers (account_id) select id from accounts where email = ${trainer.user.email} and tenant_id is null`;
    expect((await call(trainer, "GET", "/v1/creative/access?scope=platform")).json().canTeach).toBe(false);
    expect(
      (
        await call(trainer, "POST", "/v1/creative/spaces", {
          scope: "platform",
          kind: "class",
          title: "No second step",
        })
      ).statusCode,
    ).toBe(403);
    expect((await admin.trainer(trainer.user.email, true)).statusCode).toBe(200);
    expect((await call(trainer, "GET", "/v1/creative/access?scope=platform")).json().canTeach).toBe(true);
    await make(trainer, "platform", "class");
    const room = await make(owner, "platform", "group");
    const url = `/v1/creative/spaces/${room.id}`;
    expect(
      (await call(owner, "POST", `${url}/members`, { email: student.user.email, role: "trainer" })).statusCode,
    ).toBe(409);
    expect(
      (await call(owner, "POST", `${url}/members`, { email: trainer.user.email, role: "trainer" })).statusCode,
    ).toBe(201);
    await call(trainer, "POST", `${url}/accept`);
    expect((await call(trainer, "PATCH", url, { title: "Trainer change" })).statusCode).toBe(200);
    await admin.trainer(trainer.user.email, false);
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    expect(
      (await call(trainer, "POST", "/v1/creative/spaces", { scope: "platform", kind: "class", title: "Revoked" }))
        .statusCode,
    ).toBe(403);
  });

  it("removes existing access after an organisation trainer's demotion", async () => {
    const org = await signup(ctx.app);
    const trainer = await addUser(ctx.app, org, "trainer");
    await call(org, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true });
    const orgRoom = await make(org, "organisation", "group");
    const url = `/v1/creative/spaces/${orgRoom.id}`;
    await call(org, "POST", `${url}/members`, { email: trainer.user.email, role: "trainer" });
    await call(trainer, "POST", `${url}/accept`);
    await ctx.services.sql`update users set roles = array['student']::text[] where id = ${trainer.user.id}`;
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    const detail = (await call(org, "GET", url)).json();
    const member = detail.members.find((m: { me: boolean }) => !m.me);
    expect(
      (await call(org, "PATCH", `${url}/members/${member.id}`, { role: "student", active: false })).statusCode,
    ).toBe(200);
  });

  it("makes archives readable, blocks new invitations and disables access immediately", async () => {
    const owner = await learner(),
      student = await learner();
    const room = await make(owner);
    const url = `/v1/creative/spaces/${room.id}`;
    await call(owner, "POST", `${url}/members`, { email: student.user.email });
    expect((await call(owner, "PATCH", url, { status: "archived" })).statusCode).toBe(200);
    expect((await call(owner, "GET", url)).statusCode).toBe(200);
    expect((await call(student, "POST", `${url}/accept`)).statusCode).toBe(404);
    expect((await call(owner, "POST", `${url}/members`, { email: student.user.email })).statusCode).toBe(409);
    await call(owner, "PATCH", url, { status: "active" });
    expect((await call(student, "POST", `${url}/accept`)).statusCode).toBe(200);
    await admin.creative(false);
    expect((await call(owner, "GET", url)).statusCode).toBe(404);
    await platformOn();
    const events = await ctx.services.sql`select type from creative_events where space_id = ${room.id}`;
    expect(events.map((e) => e.type)).toContain("member.accepted");
  });
});
