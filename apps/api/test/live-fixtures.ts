// The live session tests' shared fixtures: a started session with an owner, a trainer and a learner, joining,
// listening to a session's events and reading its outbox. live*.test.ts are one topic in three files (each
// builds its own app); each calls liveFixtures() with its app.
import { expect } from "vitest";
import { topics, type AuthResponse, type LiveSessionState, type SessionEvent } from "@academy/contracts";
import type { Delivery } from "../src/realtime/hub.js";
import { addUser, bearer, signup, type TestContext } from "./helpers.js";

/** An hour from now, as an ISO time: when a test session is planned. */
export const inHour = () => new Date(Date.now() + 3600_000).toISOString();

/** The live helpers on a test file's app: `ctx` gives the app once the file's beforeAll made it. */
export function liveFixtures(ctx: () => TestContext) {
  const call = async (
    user: AuthResponse,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) => ctx().app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

  async function liveSession(opts: { courseId?: string; start?: boolean } = {}) {
    const owner = await signup(ctx().app);
    const instructor = await addUser(ctx().app, owner, "trainer");
    const learner = await addUser(ctx().app, owner, "student");
    const res = await call(instructor, "POST", "/v1/live-sessions", {
      title: "Kubernetes office hours",
      scheduledStart: inHour(),
      ...(opts.courseId ? { courseId: opts.courseId } : {}),
    });
    expect(res.statusCode).toBe(201);
    const session = res.json().session;
    if (opts.start !== false) {
      await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`);
      expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(200);
    }
    return { owner, instructor, learner, session };
  }

  /** Another module of a course, for items of their own. */
  const draftModule = async (user: AuthResponse, courseId: string) =>
    (await call(user, "POST", `/v1/courses/${courseId}/modules`, { title: "Vertiefung" })).json().module as {
      id: string;
    };

  const join = async (user: AuthResponse, id: string) =>
    (await call(user, "POST", `/v1/live-sessions/${id}/join`)).json() as LiveSessionState;

  /** Collects session-channel events published through the hub. */
  async function listen(tenantId: string, sessionId: string) {
    const events: SessionEvent[] = [];
    const topic = topics.session(tenantId, sessionId);
    const listener = (m: Delivery) => m.op === "message" && events.push(m.data as SessionEvent);
    await ctx().services.hub.subscribe(topic, listener);
    return { events, stop: () => ctx().services.hub.unsubscribe(topic, listener) };
  }

  const outbox = (tenantId: string, type: string) =>
    ctx().services.sql<{ payload: { data: Record<string, unknown> } }[]>`
      select payload from outbox where tenant_id = ${tenantId} and type = ${type} order by seq
    `;
  return { call, liveSession, draftModule, join, listen, outbox };
}
