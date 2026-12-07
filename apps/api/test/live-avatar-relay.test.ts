import { createHmac, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { count, last, relayProviders, seen } from "./live-avatar-relay-providers.js";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { pgRelayStore, readTicket, unseal, type RelayCredential } from "@academy/relay-protocol";
import { loadConfig } from "../src/config.js";
import { createTutorOrg, readRelayRow } from "./live-avatar-relay-fixtures.js";
import { MAX_OPEN_PER_USER, openRelaySession } from "../src/relay/sessions.js";
import { withTenant } from "../src/db/client.js";
import { addUser, approveLive, bearer, createTestApp, relayNode, TEST_RELAY_KEY, type TestContext } from "./helpers.js";

/**
 * Live avatars through our servers (ADR 0335): the API starts LiveAvatar in LITE mode into our own
 * LiveKit room, mints OpenAI Realtime's short-lived secret with the tutor's or presenter's
 * instructions, and seals both to a relay node. The browser gets our room and our node only.
 */

const LK = { url: "wss://rtc.academy.test", apiKey: "lk_test_key", apiSecret: "lk_test_secret_0123456789abcdef" };

let server: Server;
let ctx: TestContext;
let base = "";

beforeAll(async () => {
  server = relayProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const config = loadConfig();
  ctx = await createTestApp({
    ai: { ...config.ai, fallback: null },
    aiVideo: { ...config.aiVideo, liveAvatarUrl: base },
    livekit: { url: LK.url, apiUrl: base, apiKey: LK.apiKey, apiSecret: LK.apiSecret },
  });
  await relayNode(ctx.services.sql);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
/** A LiveKit token's claims, after checking it was signed with our server's secret. */
function claims(token: string): Record<string, any> {
  const [h, p, s] = token.split(".");
  expect(createHmac("sha256", LK.apiSecret).update(`${h}.${p}`).digest("base64url")).toBe(s);
  return JSON.parse(Buffer.from(p!, "base64url").toString("utf8"));
}

const tutorOrg = ({ approveVoice = true } = {}) => createTutorOrg(ctx, base, approveVoice);

describe("the live tutor through our servers (ADR 0335)", () => {
  it("starts LiveAvatar in LITE mode into our room; the browser gets our room and our node, no provider token", async () => {
    const { owner, course } = await tutorOrg();
    // A context the earlier FULL mode left at LiveAvatar goes.
    await ctx.services.sql`update course_live_tutors set context_id = 'ctx-old' where course_id = ${course.id}`;
    expect((await call(owner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: true,
      remainingSeconds: 1200,
      maxSessionSeconds: 300,
    });

    const res = await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, { pushToTalk: true });
    expect(res.statusCode, res.body).toBe(201);
    const session = res.json().session;
    expect(session).toEqual({
      id: expect.any(String),
      maxSeconds: 300,
      media: { url: LK.url, token: expect.any(String) },
      relay: {
        url: "wss://relay.academy.test/v1/session",
        ticket: expect.any(String),
        connectBy: expect.any(String),
        sampleRate: 24000,
      },
    });
    // Nothing of a provider reaches the browser: no token, no secret, no address.
    for (const secret of ["la-session-token", "ek_avatar_secret", base, "liveavatar", "openai"])
      expect(res.body).not.toContain(secret);

    // LiveAvatar: LITE mode, our LiveKit room, a token that may only publish there. No context, no voice, no persona.
    const room = `avatar_${owner.user.tenantId}_${session.id}`;
    const token = last("/v1/sessions/token");
    expect(token).toEqual({
      mode: "LITE",
      avatar_id: "la-avatar-1",
      max_session_duration: 300,
      video_settings: { quality: "high", encoding: "H264" },
      livekit_config: { livekit_url: LK.url, livekit_room: room, livekit_client_token: expect.any(String) },
    });
    const avatar = claims(token.livekit_config.livekit_client_token);
    expect(avatar).toMatchObject({
      iss: LK.apiKey,
      sub: "avatar",
      video: {
        room,
        roomJoin: true,
        canSubscribe: false,
        canPublish: true,
        canPublishData: false,
        canPublishSources: ["camera", "microphone"],
      },
    });
    expect(avatar.video.roomAdmin).toBeUndefined();
    expect(avatar.exp - avatar.nbf).toBeLessThan(300 + 600);
    // The viewer only watches and listens, in that room only.
    expect(claims(session.media.token)).toMatchObject({
      sub: owner.user.id,
      video: { room, roomJoin: true, canSubscribe: true, canPublish: false, canPublishData: false },
    });

    // The voice: OpenAI Realtime with the tutor's instructions and the course material, at 24 kHz.
    const secret = last("/realtime/client_secrets");
    expect(secret.session.instructions).toContain("Turn the person on their side");
    expect(secret.session.instructions).toContain("You are an AI tutor");
    expect(secret.session.audio.output.format).toEqual({ type: "audio/pcm", rate: 24000 });

    // The relay node gets both, sealed: OpenAI's short-lived secret and LiveAvatar's session token, never a key.
    const [row] = await ctx.services.sql<
      { id: string; provider: string; mode: string; upstreamHost: string; credential: string; maxSeconds: number }[]
    >`
      select id, provider, mode, upstream_host, credential, max_seconds from relay_sessions where id = ${readTicket(session.relay.ticket)!.sessionId}`;
    expect(row).toMatchObject({
      provider: "liveavatar",
      mode: "live_avatar",
      upstreamHost: new URL(base).host,
      maxSeconds: 300,
    });
    expect(row!.credential).not.toContain("la-session-token");
    const credential = JSON.parse(unseal(TEST_RELAY_KEY, row!.credential, row!.id)) as RelayCredential;
    expect(credential).toEqual({
      url: expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+\/v1\/realtime\?model=gpt-realtime-mini$/),
      secret: "ek_avatar_secret",
      avatar: {
        api: base,
        sessionId: expect.stringMatching(/^la-session-/),
        sessionToken: "la-session-token",
        opening: expect.stringContaining("KI-Tutor, kein Mensch"),
      },
    });
    expect(JSON.stringify(credential)).not.toContain("la_good_key_123456");
    expect(JSON.stringify(credential)).not.toContain("openai-key-123");
    const [tutorSession] = await ctx.services.sql<
      { externalId: string }[]
    >`select external_id from live_tutor_sessions where id = ${session.id}`;
    expect(tutorSession!.externalId).toBe(credential.avatar!.sessionId);
    // The old context is queued for deletion at LiveAvatar.
    const [deletion] = await ctx.services.sql<
      { reason: string }[]
    >`select reason from provider_deletions where external_id = 'ctx-old' and kind = 'context'`;
    expect(deletion).toEqual({ reason: "avatar_context_unused" });

    // Ending it: LiveAvatar stops (with the organisation's key, here), our room closes, the voice's seconds are recorded.
    await ctx.services
      .sql`update live_tutor_sessions set started_at = now() - interval '40 seconds' where id = ${session.id}`;
    const stops = count("/v1/sessions/stop");
    expect((await call(owner, "POST", `/v1/live-tutor/sessions/${session.id}/end`)).json()).toMatchObject({
      ok: true,
      seconds: 40,
    });
    for (let i = 0; i < 50 && count("/v1/sessions/stop") === stops; i++) await new Promise((r) => setTimeout(r, 20));
    expect(last("/v1/sessions/stop")).toEqual({ session_id: credential.avatar!.sessionId, reason: "USER_CLOSED" });
    expect(last("/twirp/livekit.RoomService/DeleteRoom")).toEqual({ room });
    const [usage] = await ctx.services.sql<{ feature: string; purpose: string; audioSeconds: string }[]>`
      select feature, purpose, audio_seconds from ai_usage where user_id = ${owner.user.id} and feature = 'live_tutor'`;
    expect(usage).toMatchObject({ feature: "live_tutor", purpose: "voice.agent" });
    expect(Number(usage!.audioSeconds)).toBe(40);
  });

  it("runs every gate before anything is minted: OpenAI's approval for the voice, the likeness consent", async () => {
    const { owner, course } = await tutorOrg({ approveVoice: false });
    const mints = () => count("/realtime/client_secrets") + count("/v1/sessions/token");
    const before = mints();
    // The voice's provider isn't approved by the organisation: closed, and it says why (ADR 0311).
    const block = {
      reason: "not_approved",
      mode: "live_conversation",
      provider: "openai",
      owner: "organisation",
      recordIn: "portal",
    };
    expect((await call(owner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      blocked: block,
    });
    const refused = await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {});
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "live_provider_not_approved", ...block });
    expect(mints()).toBe(before);
    // An own avatar of a real person without their consent (ADR 0288): refused before anything too.
    await approveLive(ctx.app, owner, "openai", "live_conversation");
    await ctx.services.sql`update course_live_tutors set avatar_id = 'la-twin' where course_id = ${course.id}`;
    expect((await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).json().error).toBe(
      "likeness_consent_missing",
    );
    expect(mints()).toBe(before);
    expect((await ctx.services.sql`select 1 from live_tutor_sessions where course_id = ${course.id}`).length).toBe(0);
    // A learner whose organisation hasn't turned the AI on for learners: no voice, so no tutor.
    await ctx.services.sql`update course_live_tutors set avatar_id = 'la-avatar-1' where course_id = ${course.id}`;
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
    });
    expect((await call(learner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).json().error).toBe(
      "ai_not_enabled",
    );
    expect(mints()).toBe(before);
  });
});

describe("the presenter through our servers (ADR 0335)", () => {
  it("hands the node the slides' scripts, never the notes; the browser names a slide", async () => {
    const { owner } = await tutorOrg();
    await approveLive(ctx.app, owner, "liveavatar", "presenter");
    const presenter = {
      provider: "liveavatar",
      avatarId: "la-avatar-1",
      avatarName: "Wayne",
      voiceId: null,
      language: "de",
      autoAdvance: true,
      questions: true,
      maxSessionMinutes: 5,
      dailyMinutes: 10,
    };
    const deck = {
      version: 1,
      background: "#ffffff",
      presenter,
      items: [
        {
          id: "s1",
          type: "frame",
          x: 0,
          y: 0,
          w: 1600,
          h: 900,
          rotation: 0,
          title: "Notruf",
          notes: "Nur für Trainer: Zeit im Blick behalten",
          script: "Wählen Sie die 112 und bleiben Sie ruhig.",
          fill: null,
          shape: "rect",
        },
        {
          id: "t1",
          type: "text",
          x: 100,
          y: 100,
          w: 800,
          h: 200,
          rotation: 0,
          parent: "s1",
          text: "Wer, wo, was?",
          fontSize: 48,
          color: "#0f172a",
          align: "left",
        },
        {
          id: "s2",
          type: "frame",
          x: 0,
          y: 1000,
          w: 1600,
          h: 900,
          rotation: 0,
          title: "Ohne Text",
          notes: "",
          script: "",
          fill: null,
          shape: "rect",
        },
      ],
      path: ["s1", "s2"],
    };
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe", deck })).json()
      .presentation;
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toEqual({
      connected: true,
      available: true,
      remainingSeconds: 600,
      maxSessionSeconds: 300,
    });
    const res = await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`);
    expect(res.statusCode, res.body).toBe(201);
    const session = res.json().session;
    expect(Object.keys(session).sort()).toEqual(["id", "maxSeconds", "media", "relay"]);
    expect(res.body).not.toContain("la-session-token");
    expect(last("/v1/sessions/token").livekit_config.livekit_room).toBe(`avatar_${owner.user.tenantId}_${session.id}`);
    const instructions = last("/realtime/client_secrets").session.instructions as string;
    expect(instructions).toContain("Wer, wo, was?");
    expect(instructions).not.toContain("Nur für Trainer");
    const [row] = await ctx.services.sql<
      { id: string; credential: string }[]
    >`select id, credential from relay_sessions where id = ${readTicket(session.relay.ticket)!.sessionId}`;
    const credential = JSON.parse(unseal(TEST_RELAY_KEY, row!.credential, row!.id)) as RelayCredential;
    expect(credential.avatar!.scripts).toEqual({ s1: "Wählen Sie die 112 und bleiben Sie ruhig." });
    expect(credential.avatar!.opening).toContain("KI-Moderator, kein Mensch");
    expect(JSON.stringify(credential)).not.toContain("Nur für Trainer");
    expect((await call(owner, "POST", `/v1/presenter-sessions/${session.id}/end`)).json()).toMatchObject({ ok: true });
    expect(last("/twirp/livekit.RoomService/DeleteRoom")).toEqual({
      room: `avatar_${owner.user.tenantId}_${session.id}`,
    });
  });
});

describe("a live avatar's session ends for real (ADR 0358)", () => {
  const relayRow = (ticket: string) => readRelayRow(ctx.services.sql, ticket);

  it("exchanges a pending tutor ticket at the relay limit, including rollback and two simultaneous tabs", async () => {
    const { owner, course } = await tutorOrg();
    const sql = ctx.services.sql;
    const start = () => call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {});
    const first = await start();
    expect(first.statusCode, first.body).toBe(201);
    const { session } = first.json();
    const nodeId = await relayNode(sql);
    await sql`insert into relay_sessions (id, node_id, tenant_id, user_id, provider, mode, upstream_host, connect_by, max_seconds, connected_at)
      select gen_random_uuid(), ${nodeId}, ${owner.user.tenantId}, ${owner.user.id}, 'mistral', 'live_transcription', 'test.invalid', now(), 600, now()
      from generate_series(1, ${MAX_OPEN_PER_USER - 1}::int)`;

    // Fail after a replacement ticket was made, at the point where the tutor's own insert might fail.
    const failedRef = randomUUID();
    await expect(
      withTenant(sql, { tenantId: owner.user.tenantId }, async (tx) => {
        await openRelaySession(sql, {
          user: { sub: owner.user.id, tid: owner.user.tenantId, roles: [], name: "Tutor", email: owner.user.email },
          provider: "liveavatar",
          credential: { url: "wss://test.invalid", secret: "test" },
          maxSeconds: 30,
          region: null,
          ref: failedRef,
          replacing: { tx, refs: [session.id] },
        });
        expect((await tx`select current_user as role`)[0]?.role).toBe("academy_app");
        throw new Error("recording the tutor failed");
      }),
    ).rejects.toThrow("recording the tutor failed");
    expect(await relayRow(session.relay.ticket)).toMatchObject({ endedAt: null, stopRequestedAt: null });
    expect(await sql`select id from relay_sessions where ref_id = ${failedRef}`).toHaveLength(0);

    const replacements = await Promise.all([start(), start()]);
    for (const response of replacements) expect(response.statusCode, response.body).toBe(201);
    expect((await relayRow(session.relay.ticket)).endedAt).not.toBeNull();
    const active = await sql`select ref_id from relay_sessions where user_id = ${owner.user.id} and ended_at is null`;
    expect(active).toHaveLength(MAX_OPEN_PER_USER);
    const openTutors =
      await sql`select id from live_tutor_sessions where course_id = ${course.id} and ended_at is null`;
    expect(openTutors).toHaveLength(1);
    expect(active.filter((row) => row.refId)).toEqual([{ refId: openTutors[0]!.id }]);
  });

  it("a new start stops the open session on the node and at LiveAvatar; the end route stops one not connected yet", async () => {
    const { owner, course } = await tutorOrg();
    const node = await relayNode(ctx.services.sql);
    const store = pgRelayStore(ctx.services.sql);
    const first = (await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).json().session;
    const a = await relayRow(first.relay.ticket);
    // Tied to the tutor's session; its minutes are the tutor's own, never booked as conversation minutes.
    expect(a).toMatchObject({ refId: first.id, charge: null });
    // The node takes it: it runs.
    const t = readTicket(first.relay.ticket)!;
    expect(await store.claim(node, t.sessionId, t.hash)).not.toBeNull();
    const [{ externalId }] = (await ctx.services
      .sql`select external_id from live_tutor_sessions where id = ${first.id}`) as unknown as [{ externalId: string }];
    const stops = count("/v1/sessions/stop");

    // A second tab starts again: the first one ends in our records, and its node is asked to stop it.
    const second = await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {});
    expect(second.statusCode, second.body).toBe(201);
    expect((await relayRow(first.relay.ticket)).stopRequestedAt).not.toBeNull();
    expect(await store.stops(node, [t.sessionId])).toEqual([t.sessionId]);
    // LiveAvatar stops it too, its room closes, and its use is recorded.
    for (let i = 0; i < 50 && count("/v1/sessions/stop") === stops; i++) await new Promise((r) => setTimeout(r, 20));
    expect(seen.filter((r) => r.url.endsWith("/v1/sessions/stop")).map((r) => JSON.parse(r.body).session_id)).toContain(
      externalId,
    );
    expect(
      seen.filter((r) => r.url.endsWith("/twirp/livekit.RoomService/DeleteRoom")).map((r) => JSON.parse(r.body).room),
    ).toContain(`avatar_${owner.user.tenantId}_${first.id}`);
    // Once the node ended it, it isn't asked again.
    await store.end(node, t.sessionId, { seconds: 3, framesIn: 1, framesOut: 1, reason: "stopped" });
    expect(await store.stops(node, [t.sessionId])).toEqual([]);

    // The second ends before its browser connected: its ticket is gone at once.
    const s2 = second.json().session;
    expect((await call(owner, "POST", `/v1/live-tutor/sessions/${s2.id}/end`)).json()).toMatchObject({ ok: true });
    const b = await relayRow(s2.relay.ticket);
    expect(b).toMatchObject({ connectedAt: null, endReason: "stopped", credential: null });
    expect(b.endedAt).not.toBeNull();
    const t2 = readTicket(s2.relay.ticket)!;
    expect(await store.claim(node, t2.sessionId, t2.hash)).toBeNull();
  });

  it("leaves the tutor, relay and avatar running when a replacement exceeds today's quota", async () => {
    const { owner, course } = await tutorOrg();
    const start = () => call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {});
    const first = await start();
    expect(first.statusCode).toBe(201);
    const { session } = first.json();
    // A previous completed session consumed the allowance. Use today's DB time even at midnight.
    await ctx.services.sql`
      insert into live_tutor_sessions (tenant_id, course_id, user_id, external_id, max_seconds, started_at, ended_at, seconds)
      values (${owner.user.tenantId}, ${course.id}, ${owner.user.id}, 'completed-quota-fixture', 1200, now(), now(), 1200)
    `;
    const stops = count("/v1/sessions/stop");
    const rooms = count("/twirp/livekit.RoomService/DeleteRoom");
    const refused = await start();
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error).toBe("tutor_quota");
    expect(await relayRow(session.relay.ticket)).toMatchObject({ endedAt: null, stopRequestedAt: null });
    expect(
      await ctx.services.sql`select ended_at, seconds from live_tutor_sessions where id = ${session.id}`,
    ).toMatchObject([{ endedAt: null, seconds: null }]);
    expect(count("/v1/sessions/stop")).toBe(stops);
    expect(count("/twirp/livekit.RoomService/DeleteRoom")).toBe(rooms);
  });

  it("the presenter: a long deck's scripts fit the relay's row, and a new start stops the running one", async () => {
    const { owner } = await tutorOrg();
    await approveLive(ctx.app, owner, "liveavatar", "presenter");
    const node = await relayNode(ctx.services.sql);
    const presenter = {
      provider: "liveavatar",
      avatarId: "la-avatar-1",
      avatarName: "Wayne",
      voiceId: null,
      language: "de",
      autoAdvance: true,
      questions: true,
      maxSessionMinutes: 5,
      dailyMinutes: 30,
    };
    // 70 slides of 5,000 characters of script (with umlauts): more than a relay row takes as they are.
    const frames = Array.from({ length: 70 }, (_, i) => ({
      id: `s${i}`,
      type: "frame",
      x: 0,
      y: i * 1000,
      w: 1600,
      h: 900,
      rotation: 0,
      title: `Folie ${i}`,
      notes: "",
      script: `Übung ${i}: ${"Grüße aus der Übung. ".repeat(240)}`.slice(0, 5000),
      fill: null,
      shape: "rect",
    }));
    const deck = { version: 1, background: "#ffffff", presenter, items: frames, path: frames.map((f) => f.id) };
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Lang", deck })).json()
      .presentation;
    const res = await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`);
    expect(res.statusCode, res.body).toBe(201);
    const first = res.json().session;
    const a = await relayRow(first.relay.ticket);
    expect(a.credential!.length).toBeLessThanOrEqual(400_000);
    const scripts = (JSON.parse(unseal(TEST_RELAY_KEY, a.credential!, a.id)) as RelayCredential).avatar!.scripts!;
    // The first slides' scripts, as many as fit; the rest are left out.
    expect(Object.keys(scripts).length).toBeGreaterThan(40);
    expect(Object.keys(scripts).length).toBeLessThan(70);
    expect(Object.keys(scripts)[0]).toBe("s0");

    const t = readTicket(first.relay.ticket)!;
    expect(await pgRelayStore(ctx.services.sql).claim(node, t.sessionId, t.hash)).not.toBeNull();
    expect((await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).statusCode).toBe(201);
    expect((await relayRow(first.relay.ticket)).stopRequestedAt).not.toBeNull();
    const [ended] = await ctx.services.sql<
      { endedAt: Date | null }[]
    >`select ended_at from presentation_presenter_sessions where id = ${first.id}`;
    expect(ended!.endedAt).not.toBeNull();
  });
});
