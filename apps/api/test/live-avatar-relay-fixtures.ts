/** Course, provider and database fixtures for the live avatar relay routes. */
import { expect } from "vitest";
import { readTicket } from "@academy/relay-protocol";
import { reindexCourse } from "../src/ai/knowledge.js";
import type { Sql } from "../src/db/client.js";
import { approveLive, bearer, draftCourse, signup, type TestContext } from "./helpers.js";

/** An organisation with LiveAvatar, OpenAI Realtime for the voice (set up and approved), and a course with a tutor. */
export async function createTutorOrg(ctx: TestContext, base: string, approveVoice: boolean) {
  const owner = await signup(ctx.app);
  const call = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
    ctx.app.inject({ method, url, headers: bearer(owner.token), ...(payload ? { payload } : {}) });
  const made = async (body: object) => {
    const res = await call("POST", "/v1/admin/ai/connections", { endpoint: base, ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id as string;
  };
  await made({ vendor: "compatible", models: { standard: "fake-chat" } });
  const o = await made({ vendor: "openai", apiKey: "openai-key-123", models: { voice: "gpt-realtime-mini" } });
  const routes = (await call("GET", "/v1/admin/ai")).json().ai.routes;
  expect((await call("PUT", "/v1/admin/ai/routing", { routes: { ...routes, "voice.agent": [o] } })).statusCode).toBe(
    200,
  );
  if (approveVoice) await approveLive(ctx.app, owner, "openai", "live_conversation");
  expect((await call("PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" })).statusCode).toBe(
    200,
  );
  await approveLive(ctx.app, owner, "liveavatar", "live_tutor");
  const { course, module } = await draftCourse(ctx.app, owner.token);
  await call("POST", `/v1/modules/${module.id}/learning-objects`, {
    type: "reading",
    title: "Recovery position",
    skillTags: ["first-aid.recovery"],
    content: { body: "Turn the person on their side and tilt the head back to keep the airway open." },
  });
  await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
  const saved = await call("PUT", `/v1/courses/${course.id}/live-tutor/settings`, {
    enabled: true,
    avatarId: "la-avatar-1",
    language: "de",
    maxSessionMinutes: 5,
    dailyMinutes: 20,
  });
  expect(saved.statusCode, saved.body).toBe(200);
  // Media server and relay node are there: nothing for the platform to set up.
  expect(saved.json().tutor.platformMissing).toBe(false);
  return { owner, course };
}

/** The relay row behind the browser's one-time ticket. */
export const readRelayRow = (sql: Sql, ticket: string) =>
  sql<
    {
      id: string;
      refId: string | null;
      connectedAt: Date | null;
      endedAt: Date | null;
      endReason: string | null;
      stopRequestedAt: Date | null;
      credential: string | null;
      charge: unknown;
    }[]
  >`
      select id, ref_id, connected_at, ended_at, end_reason, stop_requested_at, credential, charge from relay_sessions where id = ${readTicket(ticket)!.sessionId}`.then(
    (r) => r[0]!,
  );
