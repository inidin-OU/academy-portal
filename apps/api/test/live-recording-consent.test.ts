import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LIVE_RECORDING_CONSENT,
  topics,
  type AuthResponse,
  type LiveSessionState,
  type RecordingConsents,
  type SessionEvent,
} from "@academy/contracts";
import type { Delivery } from "../src/realtime/hub.js";
import { purgeExpiredLiveRecordings } from "../src/modules/live/recording-retention.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { platformSpeech } from "./platform-speech.js";

/**
 * Live session recordings only with each participant's consent (ADR 0309). The recorder
 * runs in the host's browser; the server decides whether it may run, who it may take in, what of
 * the transcript is kept, who may watch the recording and how long it stays.
 */

/** Speech recognition: every piece of speech "says" the same sentence. */
function fakeWhisper(): Server {
  return createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ segments: [{ start: 0, end: 1.5, text: " Guten Morgen." }] }));
    });
  });
}

let whisper: Server;
let ctx: TestContext;
let noSpeech: () => Promise<void>;
beforeAll(async () => {
  whisper = fakeWhisper();
  await new Promise<void>((r) => whisper.listen(0, "127.0.0.1", r));
  ctx = await createTestApp();
  // The platform's speech recognition on the stand-in (the console's set-up).
  noSpeech = await platformSpeech(ctx, `http://127.0.0.1:${(whisper.address() as AddressInfo).port}`);
}, 60_000);
afterAll(async () => {
  await noSpeech();
  await ctx.close();
  whisper.close();
});

const inHour = () => new Date(Date.now() + 3600_000).toISOString();
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const join = async (u: AuthResponse, id: string) =>
  (await call(u, "POST", `/v1/live-sessions/${id}/join`)).json() as LiveSessionState;
const agree = (u: AuthResponse, id: string) =>
  call(u, "PUT", `/v1/live-sessions/${id}/recording-consent`, {
    agreed: true,
    version: LIVE_RECORDING_CONSENT.version,
    locale: "en",
  });
const decline = (u: AuthResponse, id: string) =>
  call(u, "PUT", `/v1/live-sessions/${id}/recording-consent`, { agreed: false });
const recording = (u: AuthResponse, id: string, on: boolean) =>
  call(u, "POST", `/v1/live-sessions/${id}/recording-state`, { recording: on });
const consents = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/live-sessions/${id}/recording-consents`)).json() as RecordingConsents;
const upload = (u: AuthResponse, id: string) =>
  ctx.app.inject({
    method: "PUT",
    url: `/v1/live-sessions/${id}/recording`,
    headers: { ...bearer(u.token), "content-type": "video/webm" },
    payload: Buffer.alloc(2048, 1),
  });
const speech = Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]);
const say = (u: AuthResponse, id: string) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/live-sessions/${id}/captions/audio`,
    headers: { ...bearer(u.token), "content-type": "audio/wav" },
    payload: speech,
  });

async function listen(tenantId: string, sessionId: string) {
  const events: SessionEvent[] = [];
  const topic = topics.session(tenantId, sessionId);
  const listener = (m: Delivery) => m.op === "message" && events.push(m.data as SessionEvent);
  await ctx.services.hub.subscribe(topic, listener);
  return { events, stop: () => ctx.services.hub.unsubscribe(topic, listener) };
}

/** A live session with recording planned, the host in it, started. */
async function recordedSession(
  opts: { scope?: "consenting" | "presenters"; courseId?: string; owner?: AuthResponse & { slug: string } } = {},
) {
  const owner = opts.owner ?? (await signup(ctx.app));
  const host = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const res = await call(host, "POST", "/v1/live-sessions", {
    title: "Recorded office hours",
    scheduledStart: inHour(),
    recordingMode: "manual",
    ...(opts.scope ? { recordingScope: opts.scope } : {}),
    ...(opts.courseId ? { courseId: opts.courseId } : {}),
  });
  expect(res.statusCode).toBe(201);
  const session = res.json().session;
  await join(host, session.id);
  expect((await call(host, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(200);
  return { owner, host, learner, session };
}

describe("recording is off unless the host turns it on", () => {
  it("plans new sessions without recording, and refuses to record them", async () => {
    const owner = await signup(ctx.app);
    const host = await addUser(ctx.app, owner, "trainer");
    const { session } = (
      await call(host, "POST", "/v1/live-sessions", { title: "Plain", scheduledStart: inHour() })
    ).json();
    expect(session).toMatchObject({
      recordingMode: "off",
      recordingKeepDays: null,
      recordingScope: "consenting",
      recordingRan: false,
    });
    await join(host, session.id);
    await call(host, "POST", `/v1/live-sessions/${session.id}/start`);
    expect((await recording(host, session.id, true)).json().error).toBe("recording_off");
    expect((await agree(host, session.id)).json().error).toBe("recording_off");
    // Nothing recorded, nothing to upload.
    expect((await upload(host, session.id)).json().error).toBe("recording_off");
  });

  it("gives a planned recording the organisation's period, which an admin sets", async () => {
    const owner = await signup(ctx.app);
    const host = await addUser(ctx.app, owner, "trainer");
    expect((await call(owner, "GET", "/v1/admin/live-recordings")).json()).toEqual({ keepDays: 90 });
    expect((await call(host, "GET", "/v1/admin/live-recordings")).statusCode).toBe(403);
    const planned = (
      await call(host, "POST", "/v1/live-sessions", {
        title: "Before",
        scheduledStart: inHour(),
        recordingMode: "manual",
      })
    ).json().session;
    expect(planned.recordingKeepDays).toBe(90);
    expect((await call(owner, "PUT", "/v1/admin/live-recordings", { keepDays: 30 })).json()).toEqual({ keepDays: 30 });
    const after = (
      await call(host, "POST", "/v1/live-sessions", {
        title: "After",
        scheduledStart: inHour(),
        recordingMode: "manual",
      })
    ).json().session;
    expect(after.recordingKeepDays).toBe(30);
    // A session planned before keeps the period it had.
    expect((await call(host, "GET", `/v1/live-sessions/${planned.id}`)).json().session.recordingKeepDays).toBe(90);
    const own = (
      await call(host, "POST", "/v1/live-sessions", {
        title: "Own",
        scheduledStart: inHour(),
        recordingMode: "auto",
        recordingKeepDays: 14,
        recordingScope: "presenters",
      })
    ).json().session;
    expect(own).toMatchObject({ recordingKeepDays: 14, recordingScope: "presenters" });
    expect((await call(owner, "PUT", "/v1/admin/live-recordings", { keepDays: 0 })).statusCode).toBe(400);
  });
});

describe("each participant chooses", () => {
  it("records only those who agreed, asks the host first, and people who come later", async () => {
    const { owner, host, learner, session } = await recordedSession();
    const id = session.id;
    const learnerState = await join(learner, id);
    expect(learnerState.recordingConsent).toEqual({
      asked: true,
      decision: null,
      decidedAt: null,
      version: null,
      inRecording: false,
      organisation: expect.any(String),
    });

    // The host agrees like everyone before starting it.
    expect((await recording(host, id, true)).json().error).toBe("recording_consent_first");
    // Agreeing needs the words' current version.
    expect((await call(host, "PUT", `/v1/live-sessions/${id}/recording-consent`, { agreed: true })).json().error).toBe(
      "consent_text_changed",
    );
    expect(
      (
        await call(host, "PUT", `/v1/live-sessions/${id}/recording-consent`, { agreed: true, version: "1999-01-01" })
      ).json().error,
    ).toBe("consent_text_changed");
    expect((await agree(host, id)).statusCode).toBe(200);
    const started = await recording(host, id, true);
    expect(started.statusCode).toBe(200);
    // Undecided: not recorded.
    expect(started.json().recordable).toEqual([host.user.id]);
    expect(await consents(host, id)).toMatchObject({ recordable: [host.user.id], agreed: 1, declined: 0, pending: 1 });
    // Only those leading the session learn who may be recorded.
    expect((await call(learner, "GET", `/v1/live-sessions/${id}/recording-consents`)).statusCode).toBe(403);

    const sub = await listen(owner.user.tenantId, id);
    const mine = (await agree(learner, id)).json().recordingConsent;
    expect(mine).toMatchObject({
      asked: true,
      decision: "agreed",
      version: LIVE_RECORDING_CONSENT.version,
      inRecording: true,
    });
    await expect.poll(() => sub.events.some((e) => e.kind === "recording_consents")).toBe(true);
    // The event names nobody.
    expect(JSON.stringify(sub.events.filter((e) => e.kind === "recording_consents"))).not.toContain(learner.user.id);
    await sub.stop();
    expect((await consents(host, id)).recordable.sort()).toEqual([host.user.id, learner.user.id].sort());

    // Someone who comes later is asked, and isn't recorded until they agree.
    const late = await addUser(ctx.app, owner, "student");
    const lateState = await join(late, id);
    expect(lateState.session).toMatchObject({ recordingNow: true, recordingRan: true });
    expect(lateState.recordingConsent).toMatchObject({ asked: true, decision: null });
    expect((await consents(host, id)).recordable).not.toContain(late.user.id);
    // Taking part without being recorded is a choice of its own.
    expect((await decline(late, id)).json().recordingConsent).toMatchObject({
      decision: "declined",
      inRecording: false,
    });
    expect(await consents(host, id)).toMatchObject({ agreed: 2, declined: 1, pending: 0 });

    // The record keeps the words' version and hash, the period and the way of recording.
    const [row] = await ctx.services.sql<
      { textVersion: string; textHash: string; keepDays: number; scope: string; locale: string }[]
    >`
      select text_version, text_hash, keep_days, scope, locale from live_recording_consents where user_id = ${learner.user.id} and ended_at is null`;
    expect(row).toMatchObject({
      textVersion: LIVE_RECORDING_CONSENT.version,
      keepDays: 90,
      scope: "consenting",
      locale: "en",
    });
    expect(row!.textHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("stops recording someone who withdraws, and hides a recording they are in", async () => {
    const { owner, host, learner, session } = await recordedSession();
    const id = session.id;
    await join(learner, id);
    await agree(host, id);
    await agree(learner, id);
    await recording(host, id, true);
    expect((await decline(learner, id)).json().recordingConsent).toMatchObject({
      decision: "declined",
      inRecording: true,
    });
    expect((await consents(host, id)).recordable).toEqual([host.user.id]);
    expect((await join(learner, id)).session.recordingHidden).toBe(true);

    await call(host, "POST", `/v1/live-sessions/${id}/end`);
    expect((await upload(host, id)).statusCode).toBe(202);
    // Hidden from viewers; the host and administrators still open it, to decide about it.
    expect((await call(learner, "GET", `/v1/live-sessions/${id}/recording`)).json().error).toBe("recording_hidden");
    const other = await addUser(ctx.app, owner, "trainer");
    expect((await call(other, "GET", `/v1/live-sessions/${id}/recording`)).statusCode).toBe(410);
    expect((await call(host, "GET", `/v1/live-sessions/${id}/recording`)).json().recording).toMatchObject({
      hidden: true,
    });
    // Also through the video itself, for other trainers.
    const [s] = await ctx.services.sql<
      { assetId: string }[]
    >`select recording_video_asset_id as asset_id from live_sessions where id = ${id}`;
    expect((await call(other, "GET", `/v1/videos/${s!.assetId}`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/videos/${s!.assetId}/source`)).statusCode).toBe(404);
    expect((await call(owner, "GET", `/v1/videos/${s!.assetId}`)).statusCode).toBe(200);
  });

  it("lets a participant withdraw on the session's page afterwards", async () => {
    const { host, learner, session } = await recordedSession();
    const id = session.id;
    await join(learner, id);
    await agree(host, id);
    await agree(learner, id);
    await recording(host, id, true);
    await call(host, "POST", `/v1/live-sessions/${id}/end`);
    expect((await upload(host, id)).statusCode).toBe(202);
    const summary = (await call(learner, "GET", `/v1/live-sessions/${id}`)).json();
    expect(summary.recordingConsent).toMatchObject({ decision: "agreed", inRecording: true });
    expect((await call(learner, "GET", `/v1/live-sessions/${id}/recording`)).statusCode).toBe(200);
    // Agreeing anew is for the room; withdrawing works afterwards.
    const out = (await decline(learner, id)).json();
    expect(out.recordingConsent).toMatchObject({ decision: "declined" });
    expect((await call(learner, "GET", `/v1/live-sessions/${id}/recording`)).statusCode).toBe(410);
    expect((await agree(learner, id)).json().error).toBe("ended");
    // Nothing was deleted.
    const [s] = await ctx.services.sql<
      { assetId: string | null }[]
    >`select recording_video_asset_id as asset_id from live_sessions where id = ${id}`;
    expect(s!.assetId).not.toBeNull();
  });

  it("hides a recording when a person in it is erased, and exports the person's choices first", async () => {
    const { owner, host, learner, session } = await recordedSession();
    const id = session.id;
    await join(learner, id);
    await agree(host, id);
    await agree(learner, id);
    await recording(host, id, true);
    const exported = (await call(learner, "GET", "/v1/me/export")).json();
    expect(exported.live.recordingConsents).toHaveLength(1);
    expect(JSON.stringify(exported.live.recordingConsents)).toContain(LIVE_RECORDING_CONSENT.version);
    expect(JSON.stringify(exported.live.recordingConsents)).toContain(id);
    expect((await call(owner, "DELETE", `/v1/admin/users/${learner.user.id}`)).statusCode).toBe(200);
    expect((await call(host, "GET", `/v1/live-sessions/${id}`)).json().session.recordingHidden).toBe(true);
    const left = await ctx.services.sql`select 1 from live_recording_consents where user_id = ${learner.user.id}`;
    expect(left).toHaveLength(0);
  });

  it("uploads only a recording that was turned on", async () => {
    const { host, session } = await recordedSession();
    await call(host, "POST", `/v1/live-sessions/${session.id}/end`);
    expect((await upload(host, session.id)).json().error).toBe("recording_never_started");
  });

  it("keeps what people agreed to: the way of recording, and no longer period", async () => {
    const { host, learner, session } = await recordedSession();
    const id = session.id;
    await join(learner, id);
    await agree(learner, id);
    expect((await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 365 })).json().error).toBe(
      "recording_terms_fixed",
    );
    expect((await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingScope: "presenters" })).json().error).toBe(
      "recording_terms_fixed",
    );
    expect(
      (await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 30 })).json().session
        .recordingKeepDays,
    ).toBe(30);
  });

  it("lets a recording from before periods existed get one once, then only a shorter one, during and after the session", async () => {
    const { host, session } = await recordedSession();
    const id = session.id;
    await agree(host, id);
    await recording(host, id, true);
    // Running at the deploy of migration 0361: it ran, and has no period.
    await ctx.services.sql`update live_sessions set recording_keep_days = null where id = ${id}`;
    const set = await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 60 });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().session.recordingKeepDays).toBe(60);
    expect((await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 90 })).json().error).toBe(
      "recording_terms_fixed",
    );
    await call(host, "POST", `/v1/live-sessions/${id}/end`);
    expect((await upload(host, id)).statusCode).toBe(202);
    // After the end as well: no longer than agreed, shorter is fine.
    expect((await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 365 })).json().error).toBe(
      "recording_terms_fixed",
    );
    expect(
      (await call(host, "PATCH", `/v1/live-sessions/${id}`, { recordingKeepDays: 30 })).json().session
        .recordingKeepDays,
    ).toBe(30);
  });
});

describe("only presenters and slides", () => {
  it("never records attendees, keeps no transcript of them, and leaves their questions unnamed", async () => {
    const { owner, host, learner, session } = await recordedSession({ scope: "presenters" });
    const id = session.id;
    const state = await join(learner, id);
    expect(state.recordingConsent.asked).toBe(false);
    expect((await agree(learner, id)).json().error).toBe("not_recorded");
    await agree(host, id);
    await recording(host, id, true);
    expect(await consents(host, id)).toMatchObject({ recordable: [host.user.id], pending: 0 });

    // The learner may speak; captions show it live but don't keep it.
    await call(host, "POST", `/v1/live-sessions/${id}/participants/${learner.user.id}/speak`, { allowed: true });
    await call(host, "PUT", `/v1/live-sessions/${id}/captions`, { on: true, language: "de" });
    const learnerLine = await say(learner, id);
    expect(learnerLine.statusCode).toBe(201);
    expect((await say(host, id)).statusCode).toBe(201);
    const kept = await ctx.services.sql<
      { speakerId: string }[]
    >`select speaker_id from live_transcript where session_id = ${id}`;
    expect(kept.map((r) => r.speakerId)).toEqual([host.user.id]);

    // The Q&A channel: asked in the room, never part of the recording.
    const asked = await call(learner, "POST", `/v1/live-sessions/${id}/questions`, { text: "Is this recorded?" });
    expect(asked.statusCode).toBe(201);
    await call(host, "POST", `/v1/live-sessions/${id}/end`);
    const viewer = await addUser(ctx.app, owner, "student");
    const seen = (await call(viewer, "GET", `/v1/live-sessions/${id}`)).json();
    expect(seen.questions).toEqual([expect.objectContaining({ text: "Is this recorded?", authorName: "" })]);
    // The author and those leading the session still see who asked.
    expect((await call(learner, "GET", `/v1/live-sessions/${id}`)).json().questions[0].authorName).not.toBe("");
    expect((await call(host, "GET", `/v1/live-sessions/${id}`)).json().questions[0].authorName).not.toBe("");
    // The transcript shows only the people recorded, and after the session only to those who took part (ADR 0333).
    expect((await call(viewer, "GET", `/v1/live-sessions/${id}/transcript`)).json().error).toBe(
      "transcript_participants_only",
    );
    const transcript = (await call(host, "GET", `/v1/live-sessions/${id}/transcript`)).json();
    expect(transcript.lines.map((l: { speakerId: string }) => l.speakerId)).toEqual([host.user.id]);
  });

  it("asks an attendee who becomes a presenter", async () => {
    const { host, learner, session } = await recordedSession({ scope: "presenters" });
    const id = session.id;
    await join(learner, id);
    await call(host, "POST", `/v1/live-sessions/${id}/stage`, { userId: learner.user.id, onStage: true });
    expect((await join(learner, id)).recordingConsent).toMatchObject({ asked: true, decision: null });
    expect((await agree(learner, id)).statusCode).toBe(200);
  });
});

describe("the period", () => {
  it("deletes the video once its period passed, keeps recordings without one, and respects holds", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const a = await recordedSession({ owner, courseId: course.id });
    const legacy = await recordedSession({ owner });
    for (const s of [a, legacy]) {
      await agree(s.host, s.session.id);
      await recording(s.host, s.session.id, true);
      await call(s.host, "POST", `/v1/live-sessions/${s.session.id}/end`);
      expect((await upload(s.host, s.session.id)).statusCode).toBe(202);
    }
    // A recording from before periods existed has none.
    await ctx.services.sql`update live_sessions set recording_keep_days = null where id = ${legacy.session.id}`;
    await ctx.services
      .sql`update live_sessions set ended_at = now() - interval '91 days' where id in (${a.session.id}, ${legacy.session.id})`;

    // A hold keeps it.
    const hold = (
      await call(owner, "POST", "/v1/admin/retention/holds", { category: "recordings", reason: "legal review" })
    ).json();
    await purgeExpiredLiveRecordings(ctx.services.sql, ctx.services.store);
    expect((await call(a.host, "GET", `/v1/live-sessions/${a.session.id}`)).json().session.recordingExpired).toBe(
      false,
    );
    await call(owner, "POST", `/v1/admin/retention/holds/${hold.id}/release`, { confirm: true });

    await purgeExpiredLiveRecordings(ctx.services.sql, ctx.services.store);
    const after = (await call(a.host, "GET", `/v1/live-sessions/${a.session.id}`)).json().session;
    expect(after).toMatchObject({ recordingExpired: true, hasRecording: false });
    expect((await call(a.learner, "GET", `/v1/live-sessions/${a.session.id}/recording`)).json().error).toBe(
      "recording_expired",
    );
    const [lo] = await ctx.services.sql<
      { content: Record<string, unknown> }[]
    >`select content from learning_objects where id = ${after.recordingLearningObjectId}`;
    expect(lo!.content).toMatchObject({ recordingExpired: true, liveSessionId: a.session.id });
    expect(lo!.content).not.toHaveProperty("videoAssetId");
    // Without a period: untouched, until an administrator sets one.
    expect((await call(legacy.host, "GET", `/v1/live-sessions/${legacy.session.id}`)).json().session).toMatchObject({
      recordingExpired: false,
      hasRecording: true,
      recordingKeepDays: null,
    });
    expect(
      (await call(legacy.learner, "PATCH", `/v1/live-sessions/${legacy.session.id}`, { recordingKeepDays: 30 }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(legacy.host, "PATCH", `/v1/live-sessions/${legacy.session.id}`, { recordingKeepDays: 365 })).json()
        .session.recordingKeepDays,
    ).toBe(365);
    await purgeExpiredLiveRecordings(ctx.services.sql, ctx.services.store);
    expect((await call(legacy.host, "GET", `/v1/live-sessions/${legacy.session.id}`)).json().session.hasRecording).toBe(
      true,
    );
  }, 60_000);
});
