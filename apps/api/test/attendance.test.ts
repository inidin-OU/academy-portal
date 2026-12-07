import { randomUUID, createHash } from "node:crypto";
import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { observedMinutes, type Observation } from "../src/modules/live/attendance.js";
import { withTenant } from "../src/db/client.js";
import { BadgeIssuer, verifyBadge } from "../src/interop/badges.js";

let ctx: TestContext;
const livekit = {
  url: "ws://127.0.0.1:9",
  apiUrl: "http://127.0.0.1:9",
  apiKey: "attendance-test",
  apiSecret: "attendance-test-secret-at-least-32-characters",
};
beforeAll(async () => {
  ctx = await createTestApp({ livekit });
});
afterAll(() => ctx.close());
const call = (who: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
async function fixture(kind: "online" | "in_person" = "online", extra: object = {}) {
  const owner = await signup(ctx.app),
    trainer = await addUser(ctx.app, owner, "trainer"),
    learner = await addUser(ctx.app, owner, "student");
  const res = await call(trainer, "POST", "/v1/live-sessions", {
    title: "Attendance workshop",
    scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
    kind,
    location: kind === "in_person" ? "Room 4" : "",
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return { owner, trainer, learner, session: res.json().session };
}
async function hook(event: object, alter?: (body: string) => string) {
  const body = JSON.stringify(event);
  const token = await new SignJWT({ sha256: createHash("sha256").update(body).digest("base64") })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(livekit.apiKey)
    .setExpirationTime("2m")
    .sign(new TextEncoder().encode(livekit.apiSecret));
  return ctx.app.inject({
    method: "POST",
    url: "/v1/livekit/webhook",
    headers: { "content-type": "application/webhook+json", authorization: token },
    payload: alter ? alter(body) : body,
  });
}
const mark = (revision = 0, status = "present") => ({
  revision,
  status,
  minutes: 60,
  note: "Instructor verified participation",
});

describe("attendance evidence", () => {
  it("unions parallel connections, clips to session times and ignores long heartbeat gaps", () => {
    const at = (n: number) => new Date(n * 60_000),
      uid = randomUUID();
    const e = (kind: string, n: number, connection: string, room = "room"): Observation => ({
      kind,
      occurredAt: at(n),
      userId: uid,
      participantSid: connection,
      roomSid: room,
    });
    expect(
      observedMinutes(
        [
          e("participant_left", 50, "a"),
          e("participant_joined", -5, "a"),
          e("participant_joined", 40, "b", "breakout"),
          e("participant_left", 70, "b", "breakout"),
        ],
        uid,
        +at(0),
        +at(60),
      ),
    ).toEqual({ minutes: 60, source: "livekit" });
    expect(
      observedMinutes(
        [e("heartbeat", 0, "a"), e("heartbeat", 1, "a"), e("heartbeat", 1, "b"), e("heartbeat", 10, "a")],
        uid,
        +at(0),
        +at(60),
      ),
    ).toEqual({ minutes: 1, source: "heartbeat" });
  });
  it("verifies raw webhook bytes, deduplicates, accepts reversed delivery and closes room intervals without ending the session", async () => {
    const { owner, trainer, learner, session } = await fixture();
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(learner, "POST", `/v1/live-sessions/${session.id}/join`);
    const base = Math.floor(Date.now() / 1000) - 3600;
    await ctx.services.sql`update live_sessions set started_at=${new Date(base * 1000)} where id=${session.id}`;
    const room = { name: `${owner.user.tenantId}_${session.id}`, sid: "RM_one" },
      participant = { identity: learner.user.id, sid: "PA_one" };
    const left = { id: randomUUID(), event: "participant_left", createdAt: base + 1800, room, participant };
    expect((await hook(left)).statusCode).toBe(200);
    expect((await hook(left)).statusCode).toBe(200);
    const joined = { id: randomUUID(), event: "participant_joined", createdAt: base, room, participant };
    expect((await hook(joined, (b) => b + " ")).statusCode).toBe(401);
    expect((await hook(joined)).statusCode).toBe(200);
    expect((await hook({ id: randomUUID(), event: "room_finished", createdAt: base + 1800, room })).statusCode).toBe(
      200,
    );
    const r = await call(trainer, "GET", `/v1/live-sessions/${session.id}/attendance`);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.json().session.status).toBe("live");
    expect(r.json().rows.find((p: { userId: string }) => p.userId === learner.user.id)).toMatchObject({
      observedMinutes: 30,
      source: "livekit",
      status: null,
    });
    const events = await ctx.services.sql`select id from live_attendance_events where session_id=${session.id}`;
    expect(events).toHaveLength(3);
  });
  it("requires confirmed attendance to complete a session lesson and a mandatory training round, protects credited results", async () => {
    const { owner, trainer, learner, session } = await fixture("in_person");
    const { course, module, lo } = await draftCourse(ctx.app, trainer.token);
    await call(trainer, "PATCH", `/v1/live-sessions/${session.id}`, { courseId: course.id });
    const lesson = await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "session",
      title: "Workshop attendance",
      content: { sessionIds: [session.id] },
    });
    expect(lesson.statusCode, lesson.body).toBe(201);
    const id = lesson.json().learningObject.id;
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`);
    const team = (await call(owner, "POST", "/v1/teams", { name: "Participants" })).json().team;
    await call(owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [learner.user.id] });
    await call(owner, "POST", `/v1/teams/${team.id}/requirements`, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 14,
    });
    expect(
      (await call(learner, "POST", `/v1/learning-objects/${id}/sessions`, { sessionId: session.id })).statusCode,
    ).toBe(200);
    await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    expect((await call(learner, "PUT", `/v1/learning-objects/${id}/progress`, { completed: true })).json().error).toBe(
      "session_completion",
    );
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    expect((await call(trainer, "POST", `/v1/live-sessions/${session.id}/media-token`)).statusCode).toBe(409);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    const path = `/v1/live-sessions/${session.id}/attendance/${learner.user.id}`;
    expect((await call(learner, "PUT", path, mark())).statusCode).toBe(403);
    const otherTrainer = await addUser(ctx.app, owner, "trainer");
    expect([403, 404]).toContain((await call(otherTrainer, "PUT", path, mark())).statusCode);
    const confirmed = await call(trainer, "PUT", path, mark());
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect((await call(learner, "GET", `/v1/courses/${course.id}/progress`)).json().progress.percentComplete).toBe(100);
    const records = await ctx.services.sql`select status from training_records where user_id=${learner.user.id}`;
    expect(records[0]!.status).toBe("completed");
    expect(
      await ctx.services.sql`select * from training_attendance_evidence where tenant_id=${owner.user.tenantId}`,
    ).toHaveLength(1);
    expect((await call(trainer, "PUT", path, mark())).json().error).toBe("attendance_changed");
    expect((await call(trainer, "PUT", path, mark(1, "absent"))).json().error).toBe("attendance_revocation_required");
    expect((await call(trainer, "PUT", path, { ...mark(1), note: "Clarification added" })).statusCode).toBe(200);
    expect((await call(learner, "GET", path + "/history")).json().events).toHaveLength(2);
    // Repeated confirmation after a learner reset cannot reuse previously credited attendance.
    await ctx.services.sql`delete from lo_progress where user_id=${learner.user.id} and learning_object_id=${id}`;
    expect((await call(trainer, "PUT", path, mark(2))).statusCode).toBe(200);
    expect(
      await ctx.services.sql`select * from lo_progress where user_id=${learner.user.id} and learning_object_id=${id}`,
    ).toHaveLength(0);
  });
  it("revokes exactly dependent progress, rounds and credentials and preserves unrelated evidence", async () => {
    const { owner, trainer, learner, session } = await fixture("in_person");
    const { course, module, lo } = await draftCourse(ctx.app, trainer.token);
    await call(trainer, "PATCH", `/v1/live-sessions/${session.id}`, { courseId: course.id });
    const lesson = (
      await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "session",
        title: "Attendance",
        content: { sessionIds: [session.id] },
      })
    ).json().learningObject;
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`);
    const team = (await call(owner, "POST", "/v1/teams", { name: "Required workshop" })).json().team;
    await call(owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [learner.user.id] });
    await call(owner, "POST", `/v1/teams/${team.id}/requirements`, { courseId: course.id, kind: "mandatory" });
    await call(learner, "POST", `/v1/learning-objects/${lesson.id}/sessions`, { sessionId: session.id });
    await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    const path = `/v1/live-sessions/${session.id}/attendance/${learner.user.id}`;
    expect((await call(trainer, "PUT", path, mark())).statusCode).toBe(200);
    const [round] = await ctx.services.sql<
      { id: string; dueAt: Date; completedAt: Date }[]
    >`select id,due_at,completed_at from training_records where user_id=${learner.user.id}`;
    const unrelated = await draftCourse(ctx.app, trainer.token, "Unrelated qualification");
    await call(trainer, "POST", `/v1/courses/${unrelated.course.id}/publish`);
    await call(learner, "PUT", `/v1/learning-objects/${unrelated.lo.id}/progress`, { completed: true });
    const issuer = new BadgeIssuer(ctx.services.kms, "http://localhost:4000");
    const badges = await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, async (tx) => {
      const input = {
        tenantId: owner.user.tenantId,
        tenantName: "Academy",
        userId: learner.user.id,
        email: learner.user.email,
        course,
      };
      return {
        course: await issuer.issueForCourse(tx, input),
        round: await issuer.issueForRound(tx, {
          ...input,
          record: { id: round!.id, completedAt: round!.completedAt, validUntil: null },
        }),
        unrelated: await issuer.issueForCourse(tx, { ...input, course: unrelated.course }),
      };
    });
    expect((await call(trainer, "PUT", path, mark(1, "absent"))).statusCode).toBe(409);
    const revoked = await call(trainer, "PUT", path, { ...mark(1, "absent"), confirmRevocation: true });
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect(revoked.json()).toMatchObject({ revokedBadges: 2, invalidatedRecords: 1 });
    const progress = await ctx.services.sql<
      { learningObjectId: string; status: string }[]
    >`select learning_object_id,status from lo_progress where user_id=${learner.user.id}`;
    expect(progress.find((p) => p.learningObjectId === lesson.id)?.status).toBe("in_progress");
    expect(progress.find((p) => p.learningObjectId === lo.id)?.status).toBe("completed");
    expect(progress.find((p) => p.learningObjectId === unrelated.lo.id)?.status).toBe("completed");
    const records = await ctx.services.sql<
      { id: string; status: string; dueAt: Date }[]
    >`select id,status,due_at from training_records where user_id=${learner.user.id}`;
    expect(records.find((r) => r.id === round!.id)?.status).toBe("dropped");
    expect(records.find((r) => r.status === "open")?.dueAt).toEqual(round!.dueAt);
    for (const [key, b] of Object.entries(badges)) {
      const [row] = await ctx.services.sql<{ jwt: string }[]>`select jwt from badges where id=${b.id}`;
      expect((await verifyBadge(ctx.services.sql, row!.jwt)).valid).toBe(key === "unrelated");
    }
    expect((await call(trainer, "PUT", path, { ...mark(2), confirmRevocation: true })).json().error).toBe(
      "attendance_revoked",
    );
    expect((await call(learner, "GET", path + "/history")).json().events).toHaveLength(2);
  });
  it("scopes CSV, history and database reads to current direct reports, even with an old token", async () => {
    const { owner, trainer, learner, session } = await fixture();
    const manager = await addUser(ctx.app, owner, "student"),
      other = await addUser(ctx.app, owner, "student");
    await call(owner, "PATCH", `/v1/admin/employment/${learner.user.id}`, { managerId: manager.user.id });
    for (const person of [learner, other]) await call(person, "POST", `/v1/live-sessions/${session.id}/register`);
    const path = `/v1/live-sessions/${session.id}/attendance`;
    const sheet = await call(manager, "GET", path);
    expect(sheet.statusCode, sheet.body).toBe(200);
    expect(sheet.json().rows.map((r: { userId: string }) => r.userId)).toEqual([learner.user.id]);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    for (const person of [learner, other])
      expect((await call(trainer, "PUT", path + "/" + person.user.id, mark(0, "excused"))).statusCode).toBe(200);
    const rows = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: manager.user.id },
      (tx) => tx`select user_id from live_attendance_marks`,
    );
    expect(rows.map((r) => r.userId)).toEqual([learner.user.id]);
    const csv = (await call(manager, "GET", path + ".csv")).body;
    expect(csv).not.toContain(other.user.id);
    // In the reader's language; IDs and numbers as they are.
    expect(csv).toContain('"User ID","Name","Observed minutes"');
    expect(csv).toContain('"Excused"');
    await ctx.services.sql`update users set locale='de' where id=${manager.user.id}`;
    const german = (await call(manager, "GET", path + ".csv")).body;
    expect(german).toContain('"Benutzer-ID","Name","Beobachtete Minuten"');
    expect(german).toContain('"Entschuldigt"');
    expect(german).toContain(learner.user.id);
    expect((await call(manager, "GET", path + "/" + other.user.id + "/history")).statusCode).toBe(404);
    await call(owner, "PATCH", `/v1/admin/employment/${learner.user.id}`, { managerId: null });
    expect((await call(manager, "GET", path)).statusCode).toBe(404);
    const foreign = await signup(ctx.app);
    expect((await call(foreign, "GET", path)).statusCode).toBe(404);
  });
  it("allows audited corrections before credit and rechecks instructor roles", async () => {
    const { owner, trainer, learner, session } = await fixture("in_person");
    await call(learner, "POST", `/v1/live-sessions/${session.id}/register`);
    const path = `/v1/live-sessions/${session.id}/attendance/${learner.user.id}`;
    expect((await call(trainer, "PUT", path, mark())).statusCode).toBe(403);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    expect((await call(trainer, "PUT", path, mark(0, "absent"))).statusCode).toBe(200);
    expect((await call(trainer, "PUT", path, mark(1))).statusCode).toBe(200);
    await ctx.services.sql`update users set roles='{student}' where id=${trainer.user.id}`;
    expect([403, 404]).toContain((await call(trainer, "PUT", path, mark(2))).statusCode);
    expect((await call(owner, "GET", path + "/history")).json().events).toHaveLength(2);
  });
  it("uses server-time heartbeat observations without automatic confirmation", async () => {
    const { trainer, learner, session } = await fixture();
    const url = `/v1/live-sessions/${session.id}/attendance/heartbeat`,
      payload = { connectionId: randomUUID() };
    expect((await call(learner, "POST", url, payload)).statusCode).toBe(409);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    expect((await call(learner, "POST", url, payload)).statusCode).toBe(403);
    await call(learner, "POST", `/v1/live-sessions/${session.id}/join`);
    expect((await call(learner, "POST", url, payload)).statusCode).toBe(200);
    expect((await call(learner, "POST", url, payload)).statusCode).toBe(200);
    const rows = (await call(learner, "GET", `/v1/live-sessions/${session.id}/attendance`)).json().rows;
    expect(rows[0]).toMatchObject({ source: "heartbeat", status: null, observedMinutes: 0 });
  });
  it("books only the chosen series date, enforces capacity and rejects foreign-course references", async () => {
    const owner = await signup(ctx.app),
      a = await addUser(ctx.app, owner, "student"),
      b = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, owner.token),
      another = await draftCourse(ctx.app, owner.token);
    const dates = (
      await call(owner, "POST", "/v1/live-series", {
        title: "Workshop dates",
        starts: [1, 2].map((n) => new Date(Date.now() + n * 86400_000).toISOString()),
        courseId: course.id,
        capacity: 1,
      })
    ).json().sessions;
    const lesson = await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "session",
      title: "Choose a date",
      content: { seriesId: dates[0].series.id },
    });
    expect(lesson.statusCode, lesson.body).toBe(201);
    const wrong = await call(owner, "POST", `/v1/modules/${another.module.id}/learning-objects`, {
      type: "session",
      title: "Wrong course",
      content: { sessionIds: [dates[0].id] },
    });
    expect(wrong.json().error).toBe("invalid_session_selection");
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const path = `/v1/learning-objects/${lesson.json().learningObject.id}/sessions`;
    expect((await call(a, "POST", path, { sessionId: dates[0].id })).statusCode).toBe(200);
    expect(await ctx.services.sql`select * from live_registrations where user_id=${a.user.id}`).toHaveLength(1);
    expect((await call(b, "POST", path, { sessionId: dates[0].id })).statusCode).toBe(409);
    expect((await call(b, "POST", path, { sessionId: dates[1].id })).statusCode).toBe(200);
  });
  it("exports and erases personal attendance, including its append-only history", async () => {
    const { owner, trainer, learner, session } = await fixture("in_person");
    await call(learner, "POST", `/v1/live-sessions/${session.id}/register`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    expect(
      (await call(trainer, "PUT", `/v1/live-sessions/${session.id}/attendance/${learner.user.id}`, mark())).statusCode,
    ).toBe(200);
    const exported = (await call(learner, "GET", "/v1/me/export")).json();
    expect(exported.attendance.confirmations).toHaveLength(1);
    expect(exported.attendance.history).toHaveLength(1);
    const erased = await call(owner, "DELETE", `/v1/admin/users/${learner.user.id}`);
    expect(erased.statusCode, erased.body).toBe(200);
    expect(await ctx.services.sql`select * from live_attendance_history where user_id=${learner.user.id}`).toHaveLength(
      0,
    );
  });
  it("retains credential provenance when an author removes the attended lesson", async () => {
    const { owner, trainer, learner, session } = await fixture("in_person");
    const { course, module, lo } = await draftCourse(ctx.app, trainer.token);
    await call(trainer, "PATCH", `/v1/live-sessions/${session.id}`, { courseId: course.id });
    const lesson = (
      await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "session",
        title: "Attendance",
        content: { sessionIds: [session.id] },
      })
    ).json().learningObject;
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`);
    await call(learner, "POST", `/v1/learning-objects/${lesson.id}/sessions`, { sessionId: session.id });
    await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    const path = `/v1/live-sessions/${session.id}/attendance/${learner.user.id}`;
    expect((await call(trainer, "PUT", path, mark())).statusCode).toBe(200);
    const issuer = new BadgeIssuer(ctx.services.kms, "http://localhost:4000");
    const badge = await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
      issuer.issueForCourse(tx, {
        tenantId: owner.user.tenantId,
        tenantName: "Academy",
        userId: learner.user.id,
        email: learner.user.email,
        course,
      }),
    );
    expect((await call(trainer, "DELETE", `/v1/learning-objects/${lesson.id}`)).statusCode).toBe(204);
    // In the trash first (ADR 0326), then deleted for good.
    const [entry] = await ctx.services.sql<{ id: string }[]>`select id from trash_items where item_id=${lesson.id}`;
    expect((await call(trainer, "DELETE", `/v1/trash/${entry!.id}`)).statusCode).toBe(200);
    const [booking] = await ctx.services
      .sql`select learning_object_id from live_attendance_bookings where session_id=${session.id}`;
    expect(booking!.learningObjectId).toBeNull();
    expect(
      (await call(trainer, "PUT", path, { ...mark(1, "absent"), confirmRevocation: true })).json().revokedBadges,
    ).toBe(1);
    const [record] = await ctx.services.sql<{ jwt: string }[]>`select jwt from badges where id=${badge.id}`;
    expect((await verifyBadge(ctx.services.sql, record!.jwt)).valid).toBe(false);
  });
  it("reaches programme rounds and their certificates, keeps rounds an elective meets otherwise, and credits no old date to a newer round (ADR 0073)", async () => {
    const issuer = new BadgeIssuer(ctx.services.kms, "http://localhost:4000");
    async function programmeWith(blocks: (a: string, b: string) => object[]) {
      const f = await fixture("in_person");
      const a = await draftCourse(ctx.app, f.trainer.token, "Workshop");
      await call(f.trainer, "PATCH", `/v1/live-sessions/${f.session.id}`, { courseId: a.course.id });
      const lesson = (
        await call(f.trainer, "POST", `/v1/modules/${a.module.id}/learning-objects`, {
          type: "session",
          title: "Attendance",
          content: { sessionIds: [f.session.id] },
        })
      ).json().learningObject;
      await call(f.trainer, "POST", `/v1/courses/${a.course.id}/publish`);
      const b = await draftCourse(ctx.app, f.trainer.token, "Online option");
      await call(f.trainer, "POST", `/v1/courses/${b.course.id}/publish`);
      const program = (await call(f.owner, "POST", "/v1/programs", { title: "Safety officer" })).json().program;
      expect(
        (await call(f.owner, "PUT", `/v1/programs/${program.id}/blocks`, { blocks: blocks(a.course.id, b.course.id) }))
          .statusCode,
      ).toBe(200);
      await call(f.owner, "POST", `/v1/courses/${program.id}/publish`);
      const team = (await call(f.owner, "POST", "/v1/teams", { name: "Officers" })).json().team;
      await call(f.owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [f.learner.user.id] });
      return { ...f, a, b, lesson, program, team };
    }
    const attend = async (f: Awaited<ReturnType<typeof programmeWith>>) => {
      await call(f.learner, "POST", `/v1/learning-objects/${f.lesson.id}/sessions`, { sessionId: f.session.id });
      await call(f.learner, "PUT", `/v1/learning-objects/${f.a.lo.id}/progress`, { completed: true });
      await call(f.trainer, "POST", `/v1/live-sessions/${f.session.id}/start`);
      await call(f.trainer, "POST", `/v1/live-sessions/${f.session.id}/end`);
    };
    const path = (f: { session: { id: string }; learner: AuthResponse }) =>
      `/v1/live-sessions/${f.session.id}/attendance/${f.learner.user.id}`;
    const round = async (userId: string) =>
      await ctx.services.sql<
        { id: string; status: string; completedAt: Date }[]
      >`select r.id,r.status,r.completed_at from training_records r where r.user_id=${userId} order by r.opened_at`;
    const certificate = (
      f: { owner: AuthResponse; learner: AuthResponse; program: { id: string; title: string } },
      r: { id: string; completedAt: Date },
    ) =>
      withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
        issuer.issueForRound(tx, {
          tenantId: f.owner.user.tenantId,
          tenantName: "Academy",
          userId: f.learner.user.id,
          email: f.learner.user.email,
          course: { ...f.program, summary: "" },
          record: { id: r.id, completedAt: r.completedAt, validUntil: null },
        }),
      );

    // Required workshop: confirming completes the programme round; revoking takes it back with its certificate.
    const required = await programmeWith((a) => [{ title: "Workshop", kind: "required", courseIds: [a] }]);
    await call(required.owner, "POST", `/v1/teams/${required.team.id}/requirements`, {
      courseId: required.program.id,
      kind: "mandatory",
    });
    await attend(required);
    expect((await call(required.trainer, "PUT", path(required), mark())).statusCode).toBe(200);
    const [done] = await round(required.learner.user.id);
    expect(done!.status).toBe("completed");
    const badge = await certificate(required, done!);
    const revoked = await call(required.trainer, "PUT", path(required), {
      ...mark(1, "absent"),
      confirmRevocation: true,
    });
    expect(revoked.json()).toMatchObject({ invalidatedRecords: 1 });
    const after = await round(required.learner.user.id);
    expect(after.map((r) => r.status)).toEqual(["dropped", "open"]);
    const [jwt] = await ctx.services.sql<{ jwt: string }[]>`select jwt from badges where id=${badge.id}`;
    expect((await verifyBadge(ctx.services.sql, jwt!.jwt)).valid).toBe(false);

    // Elective block also met by the online course: the round and its certificate stay.
    const elective = await programmeWith((a, b) => [
      { title: "Choose", kind: "elective", minCount: 1, courseIds: [a, b] },
    ]);
    await call(elective.owner, "POST", `/v1/teams/${elective.team.id}/requirements`, {
      courseId: elective.program.id,
      kind: "mandatory",
    });
    await attend(elective);
    expect((await call(elective.trainer, "PUT", path(elective), mark())).statusCode).toBe(200);
    await call(elective.learner, "PUT", `/v1/learning-objects/${elective.b.lo.id}/progress`, { completed: true });
    const [kept] = await round(elective.learner.user.id);
    expect(kept!.status).toBe("completed");
    const keptBadge = await certificate(elective, kept!);
    expect(
      (await call(elective.trainer, "PUT", path(elective), { ...mark(1, "absent"), confirmRevocation: true })).json(),
    ).toMatchObject({ invalidatedRecords: 0 });
    expect((await round(elective.learner.user.id)).map((r) => r.status)).toEqual(["completed"]);
    const [keptJwt] = await ctx.services.sql<{ jwt: string }[]>`select jwt from badges where id=${keptBadge.id}`;
    expect((await verifyBadge(ctx.services.sql, keptJwt!.jwt)).valid).toBe(true);

    // A date that ended before the programme round opened does not complete that round.
    const late = await programmeWith((a) => [{ title: "Workshop", kind: "required", courseIds: [a] }]);
    await call(late.owner, "POST", `/v1/teams/${late.team.id}/requirements`, {
      courseId: late.program.id,
      kind: "mandatory",
    });
    await attend(late);
    await ctx.services
      .sql`update live_sessions set ended_at=(select opened_at from training_records where user_id=${late.learner.user.id})-interval '1 day'
      where id=${late.session.id}`;
    expect((await call(late.trainer, "PUT", path(late), mark())).statusCode).toBe(200);
    expect((await round(late.learner.user.id)).map((r) => r.status)).toEqual(["open"]);
    expect(
      await ctx.services
        .sql`select 1 from lo_progress where user_id=${late.learner.user.id} and learning_object_id=${late.lesson.id} and status='completed'`,
    ).toHaveLength(0);
  });
});
