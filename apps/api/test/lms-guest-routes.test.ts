import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { admitLmsGuest, LMS_GUEST_ROUTES } from "../src/auth/lms-guests.js";
import type { Claims } from "../src/auth/plugin.js";
import { registeredRoutes } from "../src/http/route-inventory.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * A session from a foreign LMS (cmi5, LTI) reaches the course it launched and nothing else. The list
 * of routes it may reach is auth/lms-guests.ts; every other route answers 403 lms_guest.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (token: string, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function published(owner: Awaited<ReturnType<typeof signup>>, title: string) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  expect((await call(owner.token, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBeLessThan(300);
  return { course, lo };
}

describe("a session from a foreign LMS", () => {
  it("lists only routes that exist", () => {
    const known = new Set(registeredRoutes.map((r) => `${r.method} ${r.url}`));
    expect(Object.keys(LMS_GUEST_ROUTES).filter((r) => !known.has(r))).toEqual([]);
  });

  it("reaches its course and its lessons, and nothing else of the organisation", async () => {
    const owner = await signup(ctx.app);
    const mine = await published(owner, "The launched course");
    const other = await published(owner, "Another course");
    const learner = await addUser(ctx.app, owner, "student");
    const guest = ctx.app.jwt.sign({
      sub: learner.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: "LMS learner",
      email: learner.user.email,
      lms: { course: mine.course.id },
    });

    expect((await call(guest, "GET", "/v1/me")).statusCode).toBe(200);
    expect((await call(guest, "GET", `/v1/courses/${mine.course.id}`)).statusCode).toBe(200);
    expect(
      (await call(guest, "PUT", `/v1/learning-objects/${mine.lo.id}/progress`, { completed: true })).json().error,
    ).not.toBe("lms_guest");
    // Every AI function is off until the course's export opens it.
    const features = (await call(guest, "GET", "/v1/me/features")).json();
    expect(Object.values(features).filter((v) => v === true)).toEqual([]);

    for (const [method, url, payload] of [
      ["GET", `/v1/courses/${other.course.id}`],
      ["PUT", `/v1/learning-objects/${other.lo.id}/progress`, { completed: true }],
      ["GET", "/v1/courses"],
      ["GET", "/v1/inbox"],
      ["GET", "/v1/inbox/people?q=a"],
      ["GET", "/v1/live-sessions"],
      ["GET", "/v1/mentors"],
      ["POST", "/v1/mentor/conversations", { scope: "course", courseId: mine.course.id }],
      ["GET", "/v1/me/organisations"],
      ["POST", "/v1/me/calendar/feed"],
      // Notes are the person's own, not the launched course's.
      ["GET", "/v1/me/notes"],
      ["POST", "/v1/notes", { learningObjectId: mine.lo.id, text: "A note" }],
    ] as const) {
      const res = await call(guest, method, url, payload);
      expect(res.statusCode, url).toBe(403);
      expect(res.json().error, url).toBe("lms_guest");
    }
  });

  it("as an LMS instructor reaches the course picker only", async () => {
    const owner = await signup(ctx.app);
    const { course } = await published(owner, "A course to link");
    const learner = await addUser(ctx.app, owner, "student");
    const picker = ctx.app.jwt.sign({
      sub: learner.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: "LMS instructor",
      email: learner.user.email,
      lms: { picker: true },
    });
    expect((await call(picker, "GET", "/v1/courses")).statusCode).toBe(200);
    expect((await call(picker, "GET", `/v1/courses/${course.id}`)).json().error).toBe("lms_guest");
    expect((await call(picker, "POST", `/v1/courses/${course.id}/publish`)).json().error).toBe("lms_guest");
  });

  it("reaches the course's tutor only once the course opens it, and only for that course", async () => {
    const owner = await signup(ctx.app);
    const mine = await published(owner, "A course with a tutor");
    const other = await published(owner, "A course without");
    const learner = await addUser(ctx.app, owner, "student");
    const guest = ctx.app.jwt.sign({
      sub: learner.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: "LMS learner",
      email: learner.user.email,
      lms: { course: mine.course.id },
    });
    const ask = (courseId: string) => call(guest, "POST", "/v1/mentor/conversations", { courseId, scope: "courses" });

    // Everything off by default (ADR 0429, point 6).
    expect((await call(owner.token, "GET", `/v1/courses/${mine.course.id}/lms-functions`)).json()).toEqual({
      tutor: false,
      readAloud: false,
    });
    expect((await ask(mine.course.id)).json().error).toBe("lms_guest");
    // Only who teaches chooses.
    expect(
      (
        await call(learner.token, "PUT", `/v1/courses/${mine.course.id}/lms-functions`, {
          tutor: true,
          readAloud: false,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(owner.token, "PUT", `/v1/courses/${mine.course.id}/lms-functions`, { tutor: true, readAloud: false })
      ).json(),
    ).toEqual({ tutor: true, readAloud: false });

    // Open now for its own course (the AI itself may still be off), never for another one or for planning.
    expect((await ask(mine.course.id)).json().error).not.toBe("lms_guest");
    expect((await ask(other.course.id)).json().error).toBe("lms_guest");
    expect((await call(guest, "POST", "/v1/mentor/conversations", { scope: "plan" })).json().error).toBe("lms_guest");
    expect((await call(guest, "POST", "/v1/me/read-aloud", { text: "Hello" })).json().error).toBe("lms_guest");
  });

  // A guest opens no live connection; the same person signed in normally does.
  it("opens no realtime connection", async () => {
    const owner = await signup(ctx.app);
    const mine = await published(owner, "A course without sockets");
    const learner = await addUser(ctx.app, owner, "student");
    const guest = ctx.app.jwt.sign({
      sub: learner.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: "LMS learner",
      email: learner.user.email,
      lms: { course: mine.course.id },
    });
    const address = await ctx.app
      .listen({ host: "127.0.0.1", port: 0 })
      .catch(() => `http://127.0.0.1:${(ctx.app.server.address() as { port: number }).port}`);
    const realtime = (token: string) =>
      new Promise<string | number>((resolve) => {
        const ws = new WebSocket(`${address.replace("http", "ws")}/v1/realtime`);
        ws.on("open", () => ws.send(JSON.stringify({ op: "auth", token })));
        ws.on("message", (data) => {
          if ((JSON.parse(String(data)) as { op?: string }).op === "ready") {
            resolve("ready");
            ws.close();
          }
        });
        ws.on("close", (code) => resolve(code));
      });
    expect(await realtime(guest)).toBe(4401);
    expect(await realtime(learner.token)).toBe("ready");
  });

  // ADR 0429 point 7: the AI questions count per launch (person, course,
  // and when the guest session was signed), not per person over every course.
  it("counts a guest's AI questions per launch, and nobody else's", async () => {
    const sql = ctx.services.sql;
    const redis = ctx.services.redis;
    const [before] = await sql<{ value: unknown }[]>`select value from platform_settings where key = 'lmsGuestLimits'`;
    await sql`insert into platform_settings (key, value) values ('lmsGuestLimits', ${sql.json({ aiRequests: 2, voiceMinutes: 15 })})
      on conflict (key) do update set value = excluded.value`;
    const sub = randomUUID();
    const courseA = randomUUID();
    const courseB = randomUUID();
    const guest = (course: string, iat: number) =>
      ({
        sub,
        tid: randomUUID(),
        roles: ["student"],
        name: "LMS learner",
        email: "guest@lti.invalid",
        lms: { course },
        iat,
      }) as Claims;
    const ask = (user: Claims) => admitLmsGuest(sql, redis, user, "ai");
    try {
      const launch = guest(courseA, 1_800_000_000);
      await ask(launch);
      await ask(launch);
      await expect(ask(launch)).rejects.toMatchObject({ statusCode: 429, code: "lms_guest_limit" });
      // Another course, and a new launch of the same course, each count on their own.
      await expect(ask(guest(courseB, 1_800_000_000))).resolves.toBeUndefined();
      await expect(ask(guest(courseA, 1_800_000_100))).resolves.toBeUndefined();
      // Someone signed in normally isn't counted.
      const member = {
        sub,
        tid: randomUUID(),
        roles: ["student"],
        name: "Member",
        email: "member@example.test",
      } as Claims;
      for (let i = 0; i < 4; i++) await ask(member);
      expect(await redis.keys(`lms-guest:ai:${sub}*`)).toHaveLength(3);
    } finally {
      if (before)
        await sql`update platform_settings set value = ${sql.json(before.value as never)} where key = 'lmsGuestLimits'`;
      else await sql`delete from platform_settings where key = 'lmsGuestLimits'`;
      const keys = await redis.keys(`lms-guest:*:${sub}*`);
      if (keys.length) await redis.del(...keys);
    }
  });
});
