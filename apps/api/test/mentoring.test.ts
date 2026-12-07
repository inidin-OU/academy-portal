import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, type AuthResponse, type Booking } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import type { Delivery } from "../src/realtime/hub.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

async function mentorsAndLearner() {
  const owner = await signup(ctx.app);
  const k8s = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const py = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const learner = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  await call(k8s, "PUT", "/v1/mentors/me", { headline: "Platform engineer", expertise: ["k8s.services", "k8s.pods"] });
  await call(py, "PUT", "/v1/mentors/me", { headline: "Python dev", expertise: ["python.functions"] });
  const k8sSlots = (
    await call(k8s, "POST", "/v1/mentors/me/slots", { startsAt: inHours(24), durationMinutes: 30, count: 3 })
  ).json().slots;
  await call(py, "POST", "/v1/mentors/me/slots", { startsAt: inHours(2), durationMinutes: 30 });
  return { owner, k8s, py, learner, other, k8sSlots };
}

describe("mentoring", () => {
  it("lets mentors publish availability without overlaps", async () => {
    const { k8s, learner, k8sSlots } = await mentorsAndLearner();
    expect(k8sSlots).toHaveLength(3);
    expect(new Date(k8sSlots[1].startsAt).getTime() - new Date(k8sSlots[0].startsAt).getTime()).toBe(30 * 60_000);
    const overlap = await call(k8s, "POST", "/v1/mentors/me/slots", {
      startsAt: new Date(new Date(k8sSlots[0].startsAt).getTime() + 10 * 60_000).toISOString(),
    });
    expect(overlap.statusCode).toBe(409);
    expect((await call(k8s, "POST", "/v1/mentors/me/slots", { startsAt: inHours(-1) })).statusCode).toBe(400);
    expect((await call(learner, "PUT", "/v1/mentors/me", { headline: "me" })).statusCode).toBe(403);
    expect((await call(k8s, "GET", "/v1/mentors/me")).json().slots).toHaveLength(3);
  });

  it("ranks mentors by how well their expertise covers the learner's weak skills", async () => {
    const { learner, k8s, py } = await mentorsAndLearner();
    // Without evidence, the soonest availability comes first.
    expect((await call(learner, "GET", "/v1/mentors")).json().mentors.map((m: { userId: string }) => m.userId)).toEqual(
      [py.user.id, k8s.user.id],
    );

    // Evidence that the learner is struggling with Services.
    const [skill] = await ctx.services.sql<{ id: string }[]>`
      insert into skills (tenant_id, key, name) values (${learner.user.tenantId}, 'k8s.services', 'K8s Services') returning id
    `;
    await ctx.services.sql`
      insert into mastery (tenant_id, user_id, skill_id, p_mastery, evidence_count) values (${learner.user.tenantId}, ${learner.user.id}, ${skill!.id}, 0.2, 3)
    `;
    const ranked = (await call(learner, "GET", "/v1/mentors")).json().mentors;
    expect(ranked[0]).toMatchObject({ userId: k8s.user.id, match: { covers: ["k8s.services"] } });
    expect(ranked[0].freeSlots).toHaveLength(3);
  });

  it("books a private 1:1 session, once per slot, with calendar export, cancellation and notes", async () => {
    const { k8s, learner, other, owner, k8sSlots } = await mentorsAndLearner();
    const mentorInbox = topics.user(k8s.user.tenantId, k8s.user.id);
    const pushed: Delivery[] = [];
    const listener = (m: Delivery) => pushed.push(m);
    await ctx.services.hub.subscribe(mentorInbox, listener);

    // Two learners race for the same slot: exactly one wins.
    const [r1, r2] = await Promise.all([
      call(learner, "POST", "/v1/bookings", { slotId: k8sSlots[0].id, topic: "Services keep timing out" }),
      call(other, "POST", "/v1/bookings", { slotId: k8sSlots[0].id, topic: "Me too" }),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([201, 409]);
    const winner = r1.statusCode === 201 ? learner : other;
    const loser = winner === learner ? other : learner;
    const booking = (r1.statusCode === 201 ? r1 : r2).json().booking as Booking;
    expect(booking).toMatchObject({ status: "booked", mentor: { id: k8s.user.id }, learner: { id: winner.user.id } });
    await expect
      .poll(() => pushed.some((m) => m.op === "message" && (m.data as { kind: string }).kind === "booking"))
      .toBe(true);
    expect((await call(k8s, "POST", "/v1/bookings", { slotId: k8sSlots[1].id, topic: "self" })).statusCode).toBe(400);

    // The 1:1 room is invite-only: the mentor hosts, the learner may join, nobody else sees it.
    const session = (await call(winner, "GET", `/v1/live-sessions/${booking.liveSessionId}`)).json().session;
    expect(session).toMatchObject({ private: true, hostId: k8s.user.id });
    expect((await call(winner, "POST", `/v1/live-sessions/${booking.liveSessionId}/join`)).statusCode).toBe(200);
    expect((await call(loser, "GET", `/v1/live-sessions/${booking.liveSessionId}`)).statusCode).toBe(404);
    expect(
      (await call(loser, "GET", "/v1/live-sessions"))
        .json()
        .sessions.some((s: { id: string }) => s.id === booking.liveSessionId),
    ).toBe(false);
    // Not even admins: the room belongs to the two people's mentoring workspace.
    expect((await call(owner, "GET", `/v1/live-sessions/${booking.liveSessionId}`)).statusCode).toBe(404);

    const ics = await call(winner, "GET", `/v1/bookings/${booking.id}/ics`);
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.body).toMatch(/BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z[\s\S]*SUMMARY:Mentoring/);
    expect((await call(loser, "GET", `/v1/bookings/${booking.id}/ics`)).statusCode).toBe(404);

    // Cancelling frees the slot.
    expect((await call(winner, "POST", `/v1/bookings/${booking.id}/cancel`)).json().booking.status).toBe("cancelled");
    expect((await call(winner, "POST", `/v1/bookings/${booking.id}/cancel`)).statusCode).toBe(409);
    const rebooked = (await call(loser, "POST", "/v1/bookings", { slotId: k8sSlots[0].id, topic: "Second try" })).json()
      .booking as Booking;

    // Notes: written by the mentor, read by the learner.
    expect((await call(loser, "PUT", `/v1/bookings/${rebooked.id}/notes`, { goals: "x" })).statusCode).toBe(403);
    const noted = await call(k8s, "PUT", `/v1/bookings/${rebooked.id}/notes`, {
      goals: "Fix Service timeouts",
      discussed: "Readiness probes and endpoints",
      actionItems: ["Add a readiness probe", "Re-run the lab"],
    });
    expect(noted.json().booking).toMatchObject({ status: "completed" });
    const mine = (await call(loser, "GET", "/v1/bookings")).json().bookings;
    expect(mine.find((b: Booking) => b.id === rebooked.id).notes.actionItems).toEqual([
      "Add a readiness probe",
      "Re-run the lab",
    ]);
    await ctx.services.hub.unsubscribe(mentorInbox, listener);
  });

  it("keeps booked slots and private sessions out of the public activity feed", async () => {
    const { toActivity } = await import("../src/events/activity-consumer.js");
    const base = {
      specversion: "1.0",
      id: "e",
      source: "s",
      time: "t",
      datacontenttype: "application/json",
      tenantid: "t",
    } as const;
    expect(
      toActivity({
        ...base,
        type: "session.started",
        data: { sessionId: "s", title: "Mentoring: A with B", courseId: null, private: true },
      }),
    ).toBeNull();
    const { k8s, learner, k8sSlots } = await mentorsAndLearner();
    await call(learner, "POST", "/v1/bookings", { slotId: k8sSlots[0].id, topic: "x" });
    expect((await call(k8s, "DELETE", `/v1/mentors/me/slots/${k8sSlots[0].id}`)).statusCode).toBe(409);
    expect((await call(k8s, "DELETE", `/v1/mentors/me/slots/${k8sSlots[1].id}`)).statusCode).toBe(204);
  });
});
