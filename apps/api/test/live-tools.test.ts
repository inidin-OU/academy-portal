// A live session's tools: private notes, the recording mode, files, the breakout timer and rooms by hand, and
// whiteboard strokes without a media server. Its own file to keep live.test.ts small; fixtures in live-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIVE_RECORDING_CONSENT, topics, type AuthResponse } from "@academy/contracts";
import type { Delivery } from "../src/realtime/hub.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { inHour, liveFixtures } from "./live-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ liveMaxPublishers: 3 });
});
afterAll(() => ctx.close());

const { call, liveSession, join, listen } = liveFixtures(() => ctx);

describe("my notes", () => {
  const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

  it("keeps one private, encrypted page per person and session, also after the end", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/notes`;
    expect((await call(learner, "GET", url)).json()).toEqual({ note: null });

    expect((await call(learner, "PUT", url, { doc: doc("30 mal drücken, 2 mal beatmen") })).statusCode).toBe(200);
    await call(learner, "PUT", url, { doc: doc("30:2, Tempo 100–120") });
    expect((await call(learner, "GET", url)).json().note.doc).toEqual(doc("30:2, Tempo 100–120"));

    // Nobody else sees them, not even the host.
    expect((await call(instructor, "GET", url)).json()).toEqual({ note: null });
    // Stored encrypted.
    const [row] = await ctx.services.sql<
      { doc: unknown }[]
    >`select doc from live_notes where user_id = ${learner.user.id}`;
    expect(JSON.stringify(row!.doc)).not.toContain("Tempo");

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    await call(learner, "PUT", url, { doc: doc("Nachtrag nach dem Termin") });
    expect((await call(learner, "GET", url)).json().note.doc).toEqual(doc("Nachtrag nach dem Termin"));

    // People outside the organisation can't write into the session.
    const stranger = await signup(ctx.app);
    expect((await call(stranger, "PUT", url, { doc: doc("x") })).statusCode).toBe(404);
  });
});

describe("recording mode", () => {
  it("records only as planned, tells everyone while it runs, and plays sessions without a course too", async () => {
    const { instructor, learner, session: planned } = await liveSession();
    // Off unless the host turns it on (ADR 0309).
    expect(planned).toMatchObject({ recordingMode: "off", recordingNow: false, hasRecording: false });
    const session = (
      await call(instructor, "PATCH", `/v1/live-sessions/${planned.id}`, { recordingMode: "manual" })
    ).json().session;
    expect(session).toMatchObject({ recordingMode: "manual", recordingKeepDays: 90 });
    await join(learner, session.id);
    const state = `/v1/live-sessions/${session.id}/recording-state`;
    await call(instructor, "PUT", `/v1/live-sessions/${session.id}/recording-consent`, {
      agreed: true,
      version: LIVE_RECORDING_CONSENT.version,
    });

    // Only the host starts it; everyone sees that it runs.
    expect((await call(learner, "POST", state, { recording: true })).statusCode).toBe(403);
    expect((await call(instructor, "POST", state, { recording: true })).statusCode).toBe(200);
    expect((await join(learner, session.id)).session.recordingNow).toBe(true);
    await call(instructor, "POST", state, { recording: false });
    expect((await join(learner, session.id)).session.recordingNow).toBe(false);

    // Switched off in planning: no recording at all.
    await call(instructor, "PATCH", `/v1/live-sessions/${session.id}`, { recordingMode: "off" });
    expect((await call(instructor, "POST", state, { recording: true })).json().error).toBe("recording_off");
    const put = await ctx.app.inject({
      method: "PUT",
      url: `/v1/live-sessions/${session.id}/recording`,
      headers: { ...bearer(instructor.token), "content-type": "video/webm" },
      payload: Buffer.from("x"),
    });
    expect(put.json().error).toBe("recording_off");
    // Nothing to watch yet.
    expect((await call(learner, "GET", `/v1/live-sessions/${session.id}/recording`)).statusCode).toBe(404);
  });

  it("is planned with the session", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const { session } = (
      await call(instructor, "POST", "/v1/live-sessions", {
        title: "Aufgezeichnet",
        scheduledStart: inHour(),
        recordingMode: "auto",
      })
    ).json();
    expect(session.recordingMode).toBe("auto");
    expect(
      (
        await call(instructor, "POST", "/v1/live-sessions", {
          title: "Falsch",
          scheduledStart: inHour(),
          recordingMode: "sometimes",
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe("files", () => {
  const upload = (user: AuthResponse, sessionId: string, name: string, body: string | Buffer) =>
    ctx.app.inject({
      method: "POST",
      url: `/v1/live-sessions/${sessionId}/files`,
      headers: {
        ...bearer(user.token),
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(name),
      },
      payload: body,
    });

  it("shares handouts, lets participants share once allowed, attaches files to the chat and downloads by link", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const { events, stop } = await listen(owner.user.tenantId, session.id);

    // The trainer shares a handout; kinds that aren't allowed are refused.
    const res = await upload(instructor, session.id, "Ablauf Notruf.pdf", "%PDF-1.4 handout");
    expect(res.statusCode).toBe(201);
    const handout = res.json().file;
    expect(handout).toMatchObject({
      name: "Ablauf Notruf.pdf",
      sizeBytes: 16,
      uploadedBy: { userId: instructor.user.id },
    });
    expect((await upload(instructor, session.id, "virus.exe", "MZ")).json().error).toBe("unsupported_file");

    // Everyone in the session gets it, and downloads it by its link, signed in (ADR 0337).
    expect((await join(learner, session.id)).files.map((f) => f.name)).toEqual(["Ablauf Notruf.pdf"]);
    const download = await ctx.app.inject({ method: "GET", url: handout.url, headers: bearer(learner.token) });
    expect(download.statusCode).toBe(200);
    expect(download.headers["content-type"]).toBe("application/pdf");
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.body).toBe("%PDF-1.4 handout");
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/live-files/forged.token", headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(403);

    // Participants only once the host allows it.
    expect((await upload(learner, session.id, "Notizen.txt", "30:2")).statusCode).toBe(403);
    await call(instructor, "PATCH", `/v1/live-sessions/${session.id}`, { participantUploads: true });
    expect((await join(learner, session.id)).session.participantUploads).toBe(true);
    const mine = (await upload(learner, session.id, "Notizen.txt", "30:2")).json().file;

    // As a chat attachment, with or without text.
    const chat = await call(learner, "POST", `/v1/live-sessions/${session.id}/chat`, { fileId: mine.id });
    expect(chat.statusCode).toBe(201);
    expect(chat.json().message).toMatchObject({ text: "", file: { id: mine.id, name: "Notizen.txt", sizeBytes: 4 } });
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/chat`, {})).statusCode).toBe(400);

    // Others' files are removed by moderators only; then the chat shows the attachment as gone.
    expect((await call(learner, "DELETE", `/v1/live-sessions/${session.id}/files/${handout.id}`)).statusCode).toBe(403);
    expect((await call(instructor, "DELETE", `/v1/live-sessions/${session.id}/files/${mine.id}`)).statusCode).toBe(204);
    const after = await join(learner, session.id);
    expect(after.files.map((f) => f.id)).toEqual([handout.id]);
    expect(after.chat.at(-1)?.file).toBeNull();
    expect((await ctx.app.inject({ method: "GET", url: mine.url, headers: bearer(learner.token) })).statusCode).toBe(
      404,
    );

    await expect
      .poll(() => events.filter((e) => e.kind === "files").map((e) => (e.kind === "files" ? e.files.length : 0)))
      .toEqual([1, 2, 1]);
    await stop();
  });

  it("keeps people outside the session out", async () => {
    const { session } = await liveSession();
    const stranger = await signup(ctx.app);
    expect((await upload(stranger, session.id, "x.pdf", "%PDF")).statusCode).toBe(404);
  });
});

describe("breakout timer", () => {
  it("runs the rooms for a set time, which moderators extend or lift, and clears it on closing", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const base = `/v1/live-sessions/${session.id}/breakouts`;
    const endAt = async () => (await join(instructor, session.id)).session.breakoutsEndAt;
    expect(await endAt()).toBeNull();

    // Before the rooms are open, there is no time to set.
    expect((await call(instructor, "PATCH", base, { minutes: 5 })).json().error).toBe("breakouts_closed");
    const before = Date.now();
    await call(instructor, "POST", base, { rooms: 2, distribute: false, minutes: 10 });
    const first = Date.parse((await endAt())!);
    expect(first - before).toBeGreaterThan(9 * 60_000);
    expect(first - before).toBeLessThan(11 * 60_000);
    // Everyone sees it.
    expect((await join(learner, session.id)).session.breakoutsEndAt).toBe(new Date(first).toISOString());

    // Attendees don't change it; moderators set it anew or lift it.
    expect((await call(learner, "PATCH", base, { minutes: 60 })).statusCode).toBe(403);
    await call(instructor, "PATCH", base, { minutes: 2 });
    expect(Date.parse((await endAt())!)).toBeLessThan(first);
    await call(instructor, "PATCH", base, { minutes: null });
    expect(await endAt()).toBeNull();

    await call(instructor, "PATCH", base, { minutes: 3 });
    await call(instructor, "DELETE", base);
    expect(await endAt()).toBeNull();
  });
});

describe("breakout rooms by hand", () => {
  it("opens empty rooms, moves people in and back, and lets moderators visit", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const other = await addUser(ctx.app, owner, "student");
    for (const u of [learner, other]) await join(u, session.id);
    const base = `/v1/live-sessions/${session.id}/breakouts`;

    expect(
      (await call(instructor, "PUT", `${base}/assignments`, { moves: [{ userId: learner.user.id, room: 1 }] })).json()
        .error,
    ).toBe("breakouts_closed");
    expect((await call(instructor, "POST", base, { rooms: 3, distribute: false })).statusCode).toBe(200);
    let state = await join(instructor, session.id);
    expect(state.session.breakoutRooms.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(state.participants.every((p) => p.breakoutRoom === null)).toBe(true);

    // Attendees can't move anyone, not even themselves.
    expect(
      (await call(learner, "PUT", `${base}/assignments`, { moves: [{ userId: learner.user.id, room: 2 }] })).statusCode,
    ).toBe(403);
    expect(
      (await call(instructor, "PUT", `${base}/assignments`, { moves: [{ userId: learner.user.id, room: 9 }] })).json()
        .error,
    ).toBe("no_such_room");

    await call(instructor, "PUT", `${base}/assignments`, {
      moves: [
        { userId: learner.user.id, room: 2 },
        { userId: other.user.id, room: 2 },
        { userId: instructor.user.id, room: 2 },
      ],
    });
    state = await join(learner, session.id);
    expect(new Map(state.participants.map((p) => [p.userId, p.breakoutRoom]))).toEqual(
      new Map([
        [instructor.user.id, 2],
        [learner.user.id, 2],
        [other.user.id, 2],
      ]),
    );
    await call(instructor, "PATCH", `${base}/rooms/2`, { name: "Fallbeispiel Kind" });
    expect((await join(learner, session.id)).session.breakoutRooms[1]).toMatchObject({
      number: 2,
      name: "Fallbeispiel Kind",
      whiteboardId: null,
      boardOpen: false,
    });

    // Back to the main room, one person or all.
    await call(instructor, "PUT", `${base}/assignments`, { moves: [{ userId: other.user.id, room: null }] });
    expect((await join(other, session.id)).me.breakoutRoom).toBeNull();

    const { events, stop } = await listen(owner.user.tenantId, session.id);
    expect((await call(learner, "POST", `${base}/broadcast`, { text: "Noch 5 Minuten" })).statusCode).toBe(403);
    await call(instructor, "POST", `${base}/broadcast`, { text: "Noch 5 Minuten" });
    await expect
      .poll(() => events)
      .toContainEqual({ kind: "breakout_message", text: "Noch 5 Minuten", from: "A trainer" });
    await stop();

    await call(instructor, "DELETE", base);
    state = await join(instructor, session.id);
    expect(state.session.breakoutRooms).toEqual([]);
  });

  it("gives each room a whiteboard everyone in it draws on, kept for the trainers afterwards", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const outsider = await addUser(ctx.app, owner, "student");
    for (const u of [learner, outsider]) await join(u, session.id);
    const base = `/v1/live-sessions/${session.id}/breakouts`;
    await call(instructor, "POST", base, { rooms: 2, distribute: false });
    await call(instructor, "PUT", `${base}/assignments`, {
      moves: [
        { userId: learner.user.id, room: 1 },
        { userId: outsider.user.id, room: 2 },
      ],
    });

    expect((await call(outsider, "POST", `${base}/rooms/1/board`, { open: true })).statusCode).toBe(403);
    expect((await call(learner, "POST", `${base}/rooms/1/board`, { open: true })).statusCode).toBe(200);
    const room = (await join(learner, session.id)).session.breakoutRooms[0]!;
    expect(room).toMatchObject({ boardOpen: true, whiteboardId: expect.any(String) });

    const scene = { elements: [{ id: "e1", type: "ellipse", version: 2 }], appState: {}, files: {} };
    expect((await call(learner, "PUT", `${base}/rooms/1/board`, { scene })).statusCode).toBe(200);
    expect((await call(learner, "GET", `${base}/rooms/1/board`)).json()).toMatchObject({
      whiteboardId: room.whiteboardId,
      scene: { elements: [{ id: "e1" }] },
    });
    expect((await call(outsider, "GET", `${base}/rooms/1/board`)).statusCode).toBe(403);
    // Moderators look in on any room.
    expect((await call(instructor, "GET", `${base}/rooms/1/board`)).statusCode).toBe(200);

    await call(instructor, "DELETE", base);
    const boards = (await call(instructor, "GET", "/v1/whiteboards")).json().whiteboards as {
      id: string;
      title: string;
    }[];
    expect(boards.find((b) => b.id === room.whiteboardId)?.title).toBe("Kubernetes office hours – #1");
  });
});

describe("whiteboard strokes without a media server", () => {
  it("relays strokes from those who may draw, to everyone or to one person", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const { events, stop } = await listen(owner.user.tenantId, session.id);
    const update = {
      whiteboardId: crypto.randomUUID(),
      elements: [{ id: "r1", type: "rectangle", version: 2 }],
      files: {},
    };

    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/board`, { update })).statusCode).toBe(403);
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/board`, { update })).statusCode).toBe(202);
    await expect.poll(() => events).toContainEqual({ kind: "board", from: instructor.user.id, update });
    await stop();

    // The whole board for one person goes to their own channel only.
    const inbox: unknown[] = [];
    const topic = topics.user(owner.user.tenantId, learner.user.id);
    const listener = (m: Delivery) => m.op === "message" && inbox.push(m.data);
    await ctx.services.hub.subscribe(topic, listener);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/board`, {
      update: { ...update, full: true },
      to: learner.user.id,
    });
    await expect
      .poll(() => inbox)
      .toContainEqual({
        kind: "board",
        from: instructor.user.id,
        update: { ...update, full: true },
        sessionId: session.id,
      });
    await ctx.services.hub.unsubscribe(topic, listener);
  });
});
