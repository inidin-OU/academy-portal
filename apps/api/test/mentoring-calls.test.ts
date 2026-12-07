import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, type AuthResponse, type Booking, type MentoringCallEvent } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import type { Delivery } from "../src/realtime/hub.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

async function workspace() {
  const owner = await signup(ctx.app);
  const admin = await addUser(ctx.app, owner, "org_admin");
  const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const trainer = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const mentee = await addUser(ctx.app, owner, "student");
  await call(mentor, "PUT", "/v1/mentors/me", { headline: "Coach" });
  const slots = (
    await call(mentor, "POST", "/v1/mentors/me/slots", { startsAt: new Date(Date.now() + 86_400_000).toISOString() })
  ).json().slots;
  const booking = (await call(mentee, "POST", "/v1/bookings", { slotId: slots[0].id, topic: "Leading" })).json()
    .booking as Booking;
  return { owner, admin, mentor, trainer, mentee, booking, url: `/v1/mentoring/workspaces/${booking.workspaceId}` };
}

/** What reaches someone's own topic while `run` runs. */
async function received(user: AuthResponse, run: () => Promise<unknown>) {
  const got: Delivery[] = [];
  const listener = (m: Delivery) => got.push(m);
  const topic = topics.user(user.user.tenantId, user.user.id);
  await ctx.services.hub.subscribe(topic, listener);
  try {
    await run();
    await expect.poll(() => got.length).toBeGreaterThan(0);
  } finally {
    await ctx.services.hub.unsubscribe(topic, listener);
  }
  return got.filter((m) => m.op === "message").map((m) => m.data as MentoringCallEvent);
}

describe("mentoring calls", () => {
  it("rings the other one into the workspace's call room, which only the two can enter", async () => {
    const { owner, admin, mentor, trainer, mentee, url } = await workspace();
    let sessionId = "";
    const events = await received(mentor, async () => {
      const res = await call(mentee, "POST", `${url}/call`, { mode: "voice" });
      expect(res.statusCode).toBe(200);
      sessionId = res.json().sessionId;
      expect(res.json().mode).toBe("voice");
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: "mentoring.call",
        sessionId,
        mode: "voice",
        from: { id: mentee.user.id, name: mentee.user.name },
      }),
    );

    // The room: live at once, hosted by the mentor, never recorded.
    const room = (await call(mentor, "GET", `/v1/live-sessions/${sessionId}`)).json().session;
    expect(room).toMatchObject({ status: "live", hostId: mentor.user.id, private: true, recordingMode: "off" });
    expect(room.mentoringWorkspaceId).toBeTruthy();
    // The two are equals in the room: the mentee presents too.
    expect((await call(mentee, "POST", `/v1/live-sessions/${sessionId}/join`)).json().me.role).toBe("presenter");
    expect((await call(mentor, "GET", url)).json().workspace.call).toMatchObject({ sessionId });
    // Calling again while it runs rings into the same room.
    expect((await call(mentor, "POST", `${url}/call`)).json().sessionId).toBe(sessionId);

    for (const outsider of [admin, owner, trainer]) {
      expect((await call(outsider, "GET", `/v1/live-sessions/${sessionId}`)).statusCode).toBe(404);
      expect((await call(outsider, "POST", `/v1/live-sessions/${sessionId}/join`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "GET", "/v1/live-sessions"))
          .json()
          .sessions.some((s: { id: string }) => s.id === sessionId),
      ).toBe(false);
      expect((await call(outsider, "POST", `${url}/call`)).statusCode).toBe(404);
    }
    const seen = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from live_sessions where id = ${sessionId}`,
    );
    expect(seen[0]!.n).toBe(0);

    // No recording, and the room can't be opened up.
    expect(
      (await call(mentor, "POST", `/v1/live-sessions/${sessionId}/recording-state`, { recording: true })).json().error,
    ).toBe("recording_off");
    expect(
      (await call(mentor, "PATCH", `/v1/live-sessions/${sessionId}`, { visibility: "internal" })).json().error,
    ).toBe("mentoring_room");
    expect(
      (await call(mentor, "PATCH", `/v1/live-sessions/${sessionId}`, { recordingMode: "manual" })).json().error,
    ).toBe("mentoring_room");

    // Declining tells the caller.
    const back = await received(mentee, () => call(mentor, "POST", `${url}/call/decline`, { sessionId }));
    expect(back).toContainEqual(
      expect.objectContaining({ kind: "mentoring.call.declined", sessionId, by: mentor.user.id }),
    );

    // When the call ends, the next one opens a fresh room.
    expect((await call(mentor, "POST", `/v1/live-sessions/${sessionId}/end`)).statusCode).toBe(200);
    expect((await call(mentor, "GET", url)).json().workspace.call).toBeNull();
    expect((await call(mentor, "POST", `${url}/call`)).json().sessionId).not.toBe(sessionId);
  });

  it("keeps appointment rooms to the two as well, and calls end with the mentoring", async () => {
    const { admin, mentor, mentee, booking, url } = await workspace();
    const room = (await call(mentee, "GET", `/v1/live-sessions/${booking.liveSessionId}`)).json().session;
    expect(room).toMatchObject({ mentoringWorkspaceId: booking.workspaceId, recordingMode: "off" });
    expect((await call(admin, "GET", `/v1/live-sessions/${booking.liveSessionId}`)).statusCode).toBe(404);

    await call(mentor, "PATCH", url, { status: "archived" });
    expect((await call(mentee, "POST", `${url}/call`)).statusCode).toBe(409);
  });
});
