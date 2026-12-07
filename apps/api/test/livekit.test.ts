import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, trackSources, type AuthResponse, type LiveSessionState, type MediaToken } from "@academy/contracts";
import { joinToken, mediaRoom } from "../src/realtime/livekit.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

const SECRET = "test-livekit-secret-0123456789abcdef";

/** Room service calls the API made, and what the fake media server knows about connected people. */
const calls: { method: string; body: Record<string, unknown>; claims: Record<string, unknown> }[] = [];
const connected = new Map<string, { sid: string; source: string; muted: boolean }[]>();

function verify(token: string): Record<string, unknown> {
  const [h, p, sig] = token.split(".");
  const expected = createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
  if (sig !== expected) throw new Error("bad signature");
  return JSON.parse(Buffer.from(p!, "base64url").toString());
}

const fakeLiveKit: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const method = req.url!.split("/").at(-1)!;
    const body = JSON.parse(raw || "{}") as Record<string, unknown>;
    const claims = verify(String(req.headers.authorization).slice("Bearer ".length));
    calls.push({ method, body, claims });
    const tracks = connected.get(String(body.identity));
    if ((method === "UpdateParticipant" || method === "GetParticipant" || method === "MutePublishedTrack") && !tracks) {
      res
        .writeHead(404, { "content-type": "application/json" })
        .end(JSON.stringify({ code: "not_found", msg: "participant not found" }));
      return;
    }
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(
        JSON.stringify(
          method === "UpdateParticipant" || method === "GetParticipant" ? { identity: body.identity, tracks } : {},
        ),
      );
  });
});

let ctx: TestContext;
beforeAll(async () => {
  await new Promise<void>((r) => fakeLiveKit.listen(0, "127.0.0.1", r));
  const port = (fakeLiveKit.address() as { port: number }).port;
  ctx = await createTestApp({
    livekit: {
      url: "wss://rtc.academy.example",
      apiUrl: `http://127.0.0.1:${port}`,
      apiKey: "APItest",
      apiSecret: SECRET,
    },
  });
});
afterAll(async () => {
  await ctx.close();
  fakeLiveKit.close();
});

const call = async (user: AuthResponse, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

async function liveSession() {
  const owner = await signup(ctx.app);
  const instructor = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const session = (
    await call(instructor, "POST", "/v1/live-sessions", {
      title: "Office hours",
      scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
    })
  ).json().session;
  await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`);
  return { owner, instructor, learner, session };
}

const mediaToken = async (user: AuthResponse, id: string) => {
  const res = await call(user, "POST", `/v1/live-sessions/${id}/media-token`);
  return { status: res.statusCode, body: res.json() as MediaToken & { error?: string } };
};

describe("media server tokens", () => {
  it("lets presenters send everything, and attendees their camera only", async () => {
    const { instructor, learner, session } = await liveSession();
    expect((await mediaToken(instructor, session.id)).body.error).toBe("not_live");
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);

    // Not joined yet: no token.
    expect((await mediaToken(learner, session.id)).body.error).toBe("not_joined");
    const state = (await call(learner, "POST", `/v1/live-sessions/${session.id}/join`)).json() as LiveSessionState;
    expect(state.media).toEqual({ transport: "livekit", maxPublishers: 6 });

    const host = await mediaToken(instructor, session.id);
    expect(host.status).toBe(200);
    expect(host.body).toMatchObject({
      url: "wss://rtc.academy.example",
      room: mediaRoom(instructor.user.tenantId, session.id),
      sources: [...trackSources],
    });
    const hostClaims = verify(host.body.token);
    expect(hostClaims).toMatchObject({
      iss: "APItest",
      sub: instructor.user.id,
      name: instructor.user.name,
      video: {
        room: host.body.room,
        roomJoin: true,
        canSubscribe: true,
        canPublish: true,
        canPublishSources: [...trackSources],
        canPublishData: true,
      },
    });
    expect(Number(hostClaims.exp) - Date.now() / 1000).toBeGreaterThan(3600);

    const viewer = await mediaToken(learner, session.id);
    // Their own camera is always theirs to switch on; the microphone needs permission.
    expect(viewer.body.sources).toEqual(["camera"]);
    expect(verify(viewer.body.token)).toMatchObject({
      sub: learner.user.id,
      video: { canPublish: true, canPublishSources: ["camera"], canPublishData: false },
    });
  });

  it("refuses tokens to people who cannot see the session", async () => {
    const { instructor, session } = await liveSession();
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    const stranger = await signup(ctx.app);
    expect((await mediaToken(stranger, session.id)).status).toBe(404);
  });
});

describe("rights while connected", () => {
  it("grants and takes back publishing when people go on and off stage", async () => {
    const { instructor, learner, session } = await liveSession();
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(learner, "POST", `/v1/live-sessions/${session.id}/join`);
    const room = mediaRoom(instructor.user.tenantId, session.id);
    connected.set(learner.user.id, []);
    calls.length = 0;

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, { userId: learner.user.id, onStage: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: "UpdateParticipant",
      body: {
        room,
        identity: learner.user.id,
        permission: {
          can_publish: true,
          can_publish_sources: ["CAMERA", "MICROPHONE", "SCREEN_SHARE", "SCREEN_SHARE_AUDIO"],
          can_publish_data: true,
        },
      },
      claims: { iss: "APItest", video: { room, roomAdmin: true } },
    });

    // Back to attendee while publishing: microphone and screen go (and are muted); the camera stays.
    connected.set(learner.user.id, [
      { sid: "TR_cam", source: "CAMERA", muted: false },
      { sid: "TR_mic", source: "MICROPHONE", muted: false },
      { sid: "TR_screen", source: "SCREEN_SHARE", muted: false },
    ]);
    calls.length = 0;
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: learner.user.id,
      onStage: false,
    });
    expect(calls.map((c) => c.method)).toEqual(["UpdateParticipant", "MutePublishedTrack", "MutePublishedTrack"]);
    expect(calls[0]!.body.permission).toMatchObject({ can_publish: true, can_publish_sources: ["CAMERA"] });
    expect(calls.slice(1).map((c) => c.body)).toEqual([
      { room, identity: learner.user.id, track_sid: "TR_mic", muted: true },
      { room, identity: learner.user.id, track_sid: "TR_screen", muted: true },
    ]);
    connected.delete(learner.user.id);
  });

  it("takes people who are not connected right now in its stride", async () => {
    const { instructor, learner, session } = await liveSession();
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(learner, "POST", `/v1/live-sessions/${session.id}/join`);
    const res = await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: learner.user.id,
      onStage: true,
    });
    expect(res.statusCode).toBe(200);
    expect((await mediaToken(learner, session.id)).body.sources).toEqual([...trackSources]);
  });
});

describe("breakout rooms and the end", () => {
  it("sends people in a breakout to their own room, and closes the rooms afterwards", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    const second = await addUser(ctx.app, owner, "student");
    const topic = topics.session(owner.user.tenantId, session.id);
    for (const u of [learner, second]) {
      await call(u, "POST", `/v1/live-sessions/${session.id}/join`);
      await ctx.services.hub.join(topic, `conn-${u.user.id}`, { userId: u.user.id, name: u.user.name }, false);
    }
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/breakouts`, { rooms: 2 })).statusCode).toBe(
      200,
    );

    // Two attendees, at least two per room: both in room 1, presenting there.
    const token = await mediaToken(learner, session.id);
    expect(token.body).toMatchObject({
      room: mediaRoom(owner.user.tenantId, session.id, 1),
      sources: [...trackSources],
    });
    expect((await mediaToken(instructor, session.id)).body.room).toBe(mediaRoom(owner.user.tenantId, session.id));

    calls.length = 0;
    await call(instructor, "DELETE", `/v1/live-sessions/${session.id}/breakouts`);
    expect(calls).toEqual([
      expect.objectContaining({ method: "DeleteRoom", body: { room: mediaRoom(owner.user.tenantId, session.id, 1) } }),
    ]);
    expect((await mediaToken(learner, session.id)).body).toMatchObject({
      room: mediaRoom(owner.user.tenantId, session.id),
      sources: ["camera"],
    });

    calls.length = 0;
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    expect(calls).toEqual([
      expect.objectContaining({ method: "DeleteRoom", body: { room: mediaRoom(owner.user.tenantId, session.id) } }),
    ]);
  });
});

describe("without a media server", () => {
  it("keeps the peer-to-peer mesh through our TURN server and has no tokens", async () => {
    const plain = await createTestApp({
      turn: { urls: ["turns:turn.academy.test:5349?transport=tcp"], secret: "a-turn-secret-of-at-least-32-characters" },
    });
    try {
      const owner = await signup(plain.app);
      const instructor = await addUser(plain.app, owner, "trainer");
      const session = (
        await plain.app.inject({
          method: "POST",
          url: "/v1/live-sessions",
          headers: bearer(instructor.token),
          payload: { title: "Mesh", scheduledStart: new Date().toISOString() },
        })
      ).json().session;
      const state = (
        await plain.app.inject({
          method: "POST",
          url: `/v1/live-sessions/${session.id}/join`,
          headers: bearer(instructor.token),
        })
      ).json() as LiveSessionState;
      expect(state.media).toMatchObject({
        transport: "mesh",
        iceTransportPolicy: "relay",
        iceServers: [{ urls: ["turns:turn.academy.test:5349?transport=tcp"] }],
      });
      const res = await plain.app.inject({
        method: "POST",
        url: `/v1/live-sessions/${session.id}/media-token`,
        headers: bearer(instructor.token),
      });
      expect(res.json().error).toBe("no_media_server");
    } finally {
      await plain.close();
    }
  });

  it("signs tokens that expire", () => {
    const cfg = { url: "wss://x", apiUrl: "http://x", apiKey: "k", apiSecret: SECRET };
    const claims = verify(joinToken(cfg, { identity: "u1", name: "U" }, { room: "r", sources: [], data: false }, 60));
    expect(Number(claims.exp) - Number(claims.nbf)).toBeLessThanOrEqual(71);
  });
});

describe("moderation", () => {
  async function classroom() {
    const ctxs = await liveSession();
    await call(ctxs.instructor, "POST", `/v1/live-sessions/${ctxs.session.id}/start`);
    await call(ctxs.learner, "POST", `/v1/live-sessions/${ctxs.session.id}/join`);
    return {
      ...ctxs,
      room: mediaRoom(ctxs.owner.user.tenantId, ctxs.session.id),
      base: `/v1/live-sessions/${ctxs.session.id}/participants/${ctxs.learner.user.id}`,
    };
  }
  const me = async (user: AuthResponse, id: string) =>
    ((await call(user, "POST", `/v1/live-sessions/${id}/join`)).json() as LiveSessionState).me;

  it("lets attendees speak only when allowed, and takes the microphone back with the right", async () => {
    const { instructor, learner, session, room, base } = await classroom();
    expect(await me(learner, session.id)).toMatchObject({ role: "attendee", maySpeak: false });
    await call(learner, "POST", `/v1/live-sessions/${session.id}/hand`, { raised: true });

    // Attendees can't moderate.
    expect((await call(learner, "POST", `${base}/speak`, { allowed: true })).statusCode).toBe(403);

    connected.set(learner.user.id, [{ sid: "TR_cam", source: "CAMERA", muted: false }]);
    calls.length = 0;
    expect((await call(instructor, "POST", `${base}/speak`, { allowed: true })).statusCode).toBe(200);
    expect(await me(learner, session.id)).toMatchObject({ maySpeak: true, handRaised: false });
    expect(calls[0]).toMatchObject({
      method: "UpdateParticipant",
      body: { room, permission: { can_publish_sources: ["CAMERA", "MICROPHONE"] } },
    });
    expect((await mediaToken(learner, session.id)).body.sources).toEqual(["camera", "microphone"]);

    connected.set(learner.user.id, [
      { sid: "TR_cam", source: "CAMERA", muted: false },
      { sid: "TR_mic", source: "MICROPHONE", muted: false },
    ]);
    calls.length = 0;
    await call(instructor, "POST", `${base}/speak`, { allowed: false });
    expect(calls.map((c) => [c.method, c.body.track_sid])).toEqual([
      ["UpdateParticipant", undefined],
      ["MutePublishedTrack", "TR_mic"],
    ]);
    expect((await me(learner, session.id)).maySpeak).toBe(false);
    connected.delete(learner.user.id);
  });

  it("mutes for the moment, or for good with lock", async () => {
    const { owner, instructor, learner, session, room, base } = await classroom();
    await call(instructor, "POST", `${base}/speak`, { allowed: true });
    const events: unknown[] = [];
    const topic = topics.session(owner.user.tenantId, session.id);
    const listener = (m: { op: string; data?: unknown }) => m.op === "message" && events.push(m.data);
    await ctx.services.hub.subscribe(topic, listener);

    connected.set(learner.user.id, [{ sid: "TR_mic", source: "MICROPHONE", muted: false }]);
    calls.length = 0;
    await call(instructor, "POST", `${base}/mute`, {});
    expect(calls.map((c) => c.method)).toEqual(["GetParticipant", "MutePublishedTrack"]);
    expect(calls[1]!.body).toEqual({ room, identity: learner.user.id, track_sid: "TR_mic", muted: true });
    // They may unmute themselves again.
    expect((await me(learner, session.id)).maySpeak).toBe(true);

    await call(instructor, "POST", `${base}/mute`, { lock: true });
    expect((await me(learner, session.id)).maySpeak).toBe(false);
    expect((await mediaToken(learner, session.id)).body.sources).toEqual(["camera"]);
    await expect.poll(() => events).toContainEqual({ kind: "moderation", userId: learner.user.id, action: "muted" });
    await ctx.services.hub.unsubscribe(topic, listener);
    connected.delete(learner.user.id);
  });

  it("switches cameras off, never on", async () => {
    const { instructor, learner, session, room, base } = await classroom();
    connected.set(learner.user.id, [
      { sid: "TR_cam", source: "CAMERA", muted: false },
      { sid: "TR_mic", source: "MICROPHONE", muted: false },
    ]);
    calls.length = 0;
    expect((await call(instructor, "POST", `${base}/camera-off`)).statusCode).toBe(200);
    expect(calls.filter((c) => c.method === "MutePublishedTrack").map((c) => c.body)).toEqual([
      { room, identity: learner.user.id, track_sid: "TR_cam", muted: true },
    ]);
    // The camera stays theirs: the right to switch it on again is untouched.
    expect((await mediaToken(learner, session.id)).body.sources).toContain("camera");
    // There is no call that switches a camera on.
    expect((await call(instructor, "POST", `${base}/camera-on`)).statusCode).toBe(404);
    connected.delete(learner.user.id);
  });

  it("removes people for good", async () => {
    const { instructor, learner, session, room, base } = await classroom();
    calls.length = 0;
    expect((await call(instructor, "POST", `${base}/remove`)).statusCode).toBe(200);
    expect(calls).toContainEqual(
      expect.objectContaining({ method: "RemoveParticipant", body: { room, identity: learner.user.id } }),
    );

    const back = await call(learner, "POST", `/v1/live-sessions/${session.id}/join`);
    expect(back.statusCode).toBe(403);
    expect(back.json().error).toBe("removed");
    expect((await mediaToken(learner, session.id)).status).toBe(403);
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/chat`, { text: "hello?" })).statusCode).toBe(
      403,
    );
    expect(
      (await call(learner, "GET", "/v1/live-sessions")).json().sessions.map((s: { id: string }) => s.id),
    ).not.toContain(session.id);
    const people = (await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`)).json() as LiveSessionState;
    expect(people.participants.map((p) => p.userId)).not.toContain(learner.user.id);
  });

  it("lets presenters moderate attendees, but not the host or other presenters", async () => {
    const { owner, instructor, learner, session, base } = await classroom();
    const presenter = await addUser(ctx.app, owner, "student");
    const other = await addUser(ctx.app, owner, "student");
    for (const u of [presenter, other]) await call(u, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: presenter.user.id,
      onStage: true,
    });
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, { userId: other.user.id, onStage: true });
    expect(await me(presenter, session.id)).toMatchObject({ role: "presenter" });

    expect((await call(presenter, "POST", `${base}/speak`, { allowed: true })).statusCode).toBe(200);
    expect(
      (await call(presenter, "POST", `/v1/live-sessions/${session.id}/participants/${instructor.user.id}/mute`, {}))
        .statusCode,
    ).toBe(409);
    expect(
      (await call(presenter, "POST", `/v1/live-sessions/${session.id}/participants/${other.user.id}/remove`))
        .statusCode,
    ).toBe(403);
    // Only the host chooses presenters and ends the session.
    expect(
      (
        await call(presenter, "POST", `/v1/live-sessions/${session.id}/stage`, {
          userId: learner.user.id,
          onStage: true,
        })
      ).statusCode,
    ).toBe(403);
    expect((await call(presenter, "POST", `/v1/live-sessions/${session.id}/end`)).statusCode).toBe(403);
    // Presenters see what moderators see, e.g. AI drafts and poll answers.
    expect(
      (
        await call(presenter, "POST", `/v1/live-sessions/${session.id}/polls`, {
          question: "Ready?",
          options: ["Yes", "No"],
        })
      ).statusCode,
    ).toBe(201);
  });
});
