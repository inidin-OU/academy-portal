import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const livekit = {
  url: "ws://127.0.0.1:9",
  apiUrl: "http://127.0.0.1:9",
  apiKey: "roles-test",
  apiSecret: "roles-test-secret-at-least-32-characters-long",
};
beforeAll(async () => {
  ctx = await createTestApp({ livekit });
});
afterAll(() => ctx.close());
const call = (who: { token: string }, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as Record<string, unknown>;

/** The administrator's routes for reports, attendance, evidence and evaluations, and what each answers to an administrator. */
async function probe(admin: { token: string }, sessionId: string, colleague: string) {
  const report = await call(admin, "POST", "/v1/reports/training/query", { kind: "compliance" });
  const people = (await call(admin, "GET", "/v1/external-trainings/options")).json().people as
    { id: string }[] | undefined;
  return {
    report: report.statusCode,
    attendance: (await call(admin, "GET", `/v1/live-sessions/${sessionId}/attendance`)).statusCode,
    evidenceSeesColleague: !!people?.some((p) => p.id === colleague),
    evaluations: (await call(admin, "GET", "/v1/evaluations/options")).statusCode,
  };
}

describe("roles in force", () => {
  it("withholds organisation-wide reports, attendance, evidence and evaluations while administration is paused or not in the session", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, ["org_admin", "hr"]);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const session = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Workshop",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
        kind: "in_person",
        location: "Room 2",
      })
    ).json().session;
    await call(learner, "POST", `/v1/live-sessions/${session.id}/register`);

    // A pure administrator runs all of it, evaluations included, without teaching.
    expect(await probe(admin, session.id, learner.user.id)).toEqual({
      report: 200,
      attendance: 200,
      evidenceSeesColleague: true,
      evaluations: 200,
    });

    // While their administration is paused for want of a second step, none of it.
    const paused = vi.spyOn(ctx.app, "adminPaused").mockResolvedValue(true);
    try {
      const during = await probe(admin, session.id, learner.user.id);
      expect(during.report).toBe(403);
      expect([403, 404]).toContain(during.attendance);
      expect(during.evidenceSeesColleague).toBe(false);
      expect(during.evaluations).toBe(403);
      // A trainer keeps what they teach.
      expect((await call(trainer, "GET", `/v1/live-sessions/${session.id}/attendance`)).statusCode).toBe(200);
    } finally {
      paused.mockRestore();
    }

    // A session carrying fewer roles does not regain them from the database.
    const { iat: _iat, exp: _exp, ...claims } = claimsOf(admin.token);
    const narrow = { token: ctx.app.jwt.sign({ ...claims, roles: ["student"] } as never) };
    const reduced = await probe(narrow, session.id, learner.user.id);
    expect(reduced.report).toBe(403);
    expect(reduced.evidenceSeesColleague).toBe(false);
    expect(reduced.evaluations).toBe(403);
  });

  it("pauses scheduled reports of a paused administrator too", async () => {
    const { sendTrainingReports } = await import("../src/modules/teams/report-subscriptions.js");
    const owner = await signup(ctx.app);
    const admin = (await addUser(ctx.app, owner, ["org_admin", "hr"])) as AuthResponse;
    const created = await call(admin, "POST", "/v1/reports/training/subscriptions", {
      name: "Weekly",
      report: { kind: "compliance" },
      cadence: "weekly",
      enabled: true,
    });
    expect(created.statusCode, created.body).toBe(201);
    await ctx.services
      .sql`update training_report_subscriptions set next_run_at = now() - interval '1 minute' where user_id = ${admin.user.id}`;
    const mailer = ctx.services.mailer as unknown as { sent: { to: string }[] };
    const before = mailer.sent.filter((m) => m.to === admin.user.email.toLowerCase()).length;
    await sendTrainingReports(
      ctx.services.sql,
      ctx.services.mailer,
      "https://academy.test",
      new Date(),
      async (_t, userId) => userId === admin.user.id,
    );
    expect(mailer.sent.filter((m) => m.to === admin.user.email.toLowerCase()).length).toBe(before);
  });
});
