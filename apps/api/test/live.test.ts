// Live sessions: their lifecycle, the stage, polls, Q&A and chat, breakouts and recording. The presenting tests
// are in live-presenting.test.ts, notes, files and breakout rooms in live-tools.test.ts; fixtures in live-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIVE_RECORDING_CONSENT, topics, type AuthResponse } from "@academy/contracts";
import { assignRooms } from "../src/modules/live/repo.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { drain, generate, pipelineFor } from "./media-helpers.js";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { inHour, liveFixtures } from "./live-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ liveMaxPublishers: 3 });
});
afterAll(() => ctx.close());

const { call, liveSession, join, listen, outbox } = liveFixtures(() => ctx);

describe("live session lifecycle", () => {
  it("lets instructors schedule, start and end sessions, and learners join", async () => {
    const { owner, instructor, learner, session } = await liveSession({ start: false });
    expect(session).toMatchObject({ status: "scheduled", hostName: "A trainer", breakoutsOpen: false });
    expect(
      (await call(learner, "POST", "/v1/live-sessions", { title: "Mine", scheduledStart: inHour() })).statusCode,
    ).toBe(403);

    const hostState = await join(instructor, session.id);
    expect(hostState.me).toMatchObject({ role: "host", onStage: true });
    // No media server and no TURN server of our own: no audio or video (ADR 0334, LR3).
    expect(hostState.media).toEqual({ transport: "none", maxPublishers: 3 });
    const learnerState = await join(learner, session.id);
    expect(learnerState.me).toMatchObject({ role: "attendee", onStage: false, handRaised: false, breakoutRoom: null });
    expect(learnerState.participants.map((p) => p.role)).toEqual(["host", "attendee"]);

    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(403);
    const sub = await listen(owner.user.tenantId, session.id);
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(200);
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(409);
    await expect.poll(() => sub.events.some((e) => e.kind === "status" && e.session.status === "live")).toBe(true);

    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`)).statusCode).toBe(200);
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/join`)).statusCode).toBe(409);
    const list = (await call(learner, "GET", "/v1/live-sessions")).json().sessions;
    expect(list[0]).toMatchObject({ id: session.id, status: "ended" });
    expect((await outbox(owner.user.tenantId, "session.started")).length).toBe(1);
    await sub.stop();
  });

  it("hides sessions of draft courses from learners", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);
    const session = (
      await call(owner, "POST", "/v1/live-sessions", {
        title: "Course live",
        scheduledStart: inHour(),
        courseId: course.id,
      })
    ).json().session;
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/join`)).statusCode).toBe(404);
    expect((await call(learner, "GET", "/v1/live-sessions")).json().sessions).toEqual([]);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/join`)).statusCode).toBe(200);
  });
});

describe("stage", () => {
  it("brings raised hands on stage up to the publisher limit", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const others = [learner, await addUser(ctx.app, owner, "student"), await addUser(ctx.app, owner, "student")];
    for (const u of others) await join(u, session.id);

    await call(learner, "POST", `/v1/live-sessions/${session.id}/hand`, { raised: true });
    let me = (await join(learner, session.id)).me;
    expect(me.handRaised).toBe(true);

    expect(
      (await call(learner, "POST", `/v1/live-sessions/${session.id}/stage`, { userId: learner.user.id, onStage: true }))
        .statusCode,
    ).toBe(403);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, { userId: learner.user.id, onStage: true });
    me = (await join(learner, session.id)).me;
    expect(me).toMatchObject({ onStage: true, role: "presenter", handRaised: false });

    // Host + 2 presenters = 3 = the limit.
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: others[1]!.user.id,
      onStage: true,
    });
    const full = await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: others[2]!.user.id,
      onStage: true,
    });
    expect(full.statusCode).toBe(409);
    expect(full.json().error).toBe("stage_full");

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: learner.user.id,
      onStage: false,
    });
    expect((await join(learner, session.id)).me).toMatchObject({ onStage: false, role: "attendee" });
  });
});

describe("polls", () => {
  it("collects one changeable vote per person and reveals the answer on close", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const learner2 = await addUser(ctx.app, owner, "student");
    await join(learner, session.id);
    await join(learner2, session.id);

    expect(
      (await call(learner, "POST", `/v1/live-sessions/${session.id}/polls`, { question: "Q", options: ["a", "b"] }))
        .statusCode,
    ).toBe(403);
    const created = await call(instructor, "POST", `/v1/live-sessions/${session.id}/polls`, {
      question: "Which Service type is cluster-internal?",
      options: ["ClusterIP", "NodePort", "LoadBalancer"],
      correctOptionIndex: 0,
    });
    expect(created.statusCode).toBe(201);
    const poll = created.json().poll;
    const [clusterIp, nodePort] = poll.options;

    const learnerView = (await join(learner, session.id)).polls[0]!;
    expect(learnerView.correctOptionId).toBeNull();
    expect(learnerView.status).toBe("open");

    const vote = (u: AuthResponse, optionId: string) =>
      call(u, "POST", `/v1/live-sessions/${session.id}/polls/${poll.id}/vote`, { optionId });
    await vote(learner, nodePort.id);
    await vote(learner, clusterIp.id); // changed mind
    await vote(learner2, nodePort.id);
    expect((await vote(learner2, "nope")).statusCode).toBe(400);
    const counted = (await join(learner, session.id)).polls[0]!;
    expect(counted).toMatchObject({ totalVotes: 2, myVote: clusterIp.id });
    expect(counted.options.map((o) => o.votes)).toEqual([1, 1, 0]);

    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/polls/${poll.id}/close`)).statusCode).toBe(
      200,
    );
    expect((await vote(learner2, clusterIp.id)).statusCode).toBe(409);
    expect((await join(learner, session.id)).polls[0]!.correctOptionId).toBe(clusterIp.id);
    const [closed] = await outbox(owner.user.tenantId, "poll.closed");
    expect(closed!.payload.data).toMatchObject({ pollId: poll.id, correctOptionId: clusterIp.id });
  });
});

describe("Q&A and chat", () => {
  it("orders questions by upvotes, lets hosts answer, and hands unanswered ones on at the end", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const learner2 = await addUser(ctx.app, owner, "student");
    await join(learner, session.id);
    await join(learner2, session.id);
    const ask = async (u: AuthResponse, text: string) =>
      (await call(u, "POST", `/v1/live-sessions/${session.id}/questions`, { text })).json().questionId;
    const upvote = (u: AuthResponse, id: string) =>
      call(u, "POST", `/v1/live-sessions/${session.id}/questions/${id}/vote`);

    const q1 = await ask(learner, "How does kube-proxy work?");
    const q2 = await ask(learner2, "Is Ingress layer 7?");
    const q3 = await ask(learner2, "Off-topic question here");
    await upvote(learner, q2);
    await upvote(instructor, q2);
    await upvote(learner2, q1);
    expect((await upvote(learner2, q1)).json().voted).toBe(false); // toggled back off
    await upvote(learner2, q1);

    let qs = (await join(learner, session.id)).questions;
    expect(qs.map((q) => [q.text, q.votes])).toEqual([
      ["Is Ingress layer 7?", 2],
      ["How does kube-proxy work?", 1],
      ["Off-topic question here", 0],
    ]);
    expect(qs[0]!.votedByMe).toBe(true);

    expect(
      (await call(learner, "POST", `/v1/live-sessions/${session.id}/questions/${q2}/status`, { status: "answered" }))
        .statusCode,
    ).toBe(403);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/questions/${q2}/status`, {
      status: "answered",
      answer: "Yes, HTTP routing.",
    });
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/questions/${q3}/status`, { status: "dismissed" });
    qs = (await join(learner, session.id)).questions;
    expect(qs.map((q) => [q.text, q.status, q.answer])).toEqual([
      ["How does kube-proxy work?", "open", null],
      ["Is Ingress layer 7?", "answered", "Yes, HTTP routing."],
    ]);

    const sent = await call(learner, "POST", `/v1/live-sessions/${session.id}/chat`, { text: "Great session!" });
    expect((await join(instructor, session.id)).chat.map((m) => [m.name, m.text])).toEqual([
      ["A student", "Great session!"],
    ]);
    // A message without an attachment has no `file` at all; null would say "file removed".
    expect(sent.json().message).not.toHaveProperty("file");
    expect((await join(instructor, session.id)).chat[0]).not.toHaveProperty("file");

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/chat`, { text: "late" })).statusCode).toBe(
      409,
    );
    const summary = (await call(learner, "GET", `/v1/live-sessions/${session.id}`)).json();
    expect(summary.session.status).toBe("ended");
    expect(summary.questions.map((q: { text: string }) => q.text)).toEqual([
      "How does kube-proxy work?",
      "Is Ingress layer 7?",
    ]);
    expect(summary.chat).toHaveLength(1);
    const [ended] = await outbox(owner.user.tenantId, "session.ended");
    expect(ended!.payload.data).toMatchObject({
      attendeeCount: 3,
      unansweredQuestions: [{ id: q1, text: "How does kube-proxy work?", votes: 1 }],
    });
  });

  it("sends written answers to everyone's inbox, also after the end, and lists what is still open", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const learner2 = await addUser(ctx.app, owner, "student");
    const otherTrainer = await addUser(ctx.app, owner, "trainer");
    await join(learner, session.id);
    await join(learner2, session.id);
    const ask = async (u: AuthResponse, text: string) =>
      (await call(u, "POST", `/v1/live-sessions/${session.id}/questions`, { text })).json().questionId;
    const status = (id: string, payload: object) =>
      call(instructor, "POST", `/v1/live-sessions/${session.id}/questions/${id}/status`, payload);
    const inbox = async (u: AuthResponse) =>
      (await call(u, "GET", "/v1/inbox")).json().conversations as {
        id: string;
        kind: string;
        subject: string;
        canReply: boolean;
      }[];

    const spoken = await ask(learner, "Can you show the YAML?");
    const written = await ask(learner2, "Which CNI do you use?");
    const later = await ask(learner, "What about IPv6?");
    // Answered aloud: nothing to send.
    await status(spoken, { status: "answered" });
    expect(await inbox(learner)).toEqual([]);

    await status(written, { status: "answered", answer: "Cilium." });
    for (const u of [learner, learner2]) {
      const [c] = await inbox(u);
      expect(c).toMatchObject({ kind: "live", subject: "Kubernetes office hours", canReply: false });
    }
    const [conv] = await inbox(learner);
    const thread = (await call(learner, "GET", `/v1/inbox/${conv!.id}`)).json();
    expect(thread.messages.map((m: { body: string }) => m.body)).toEqual(["❓ Which CNI do you use?\n\nCilium."]);
    expect(thread.context).toMatchObject({ sessionId: session.id });
    expect((await call(learner, "POST", `/v1/inbox/${conv!.id}/messages`, { body: "Thanks" })).statusCode).toBe(403);
    // The same answer again isn't sent twice.
    await status(written, { status: "answered", answer: "Cilium." });

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    const open = (await call(instructor, "GET", "/v1/live-questions/open")).json().questions;
    expect(open).toMatchObject([
      {
        id: later,
        text: "What about IPv6?",
        authorName: "A student",
        sessionId: session.id,
        sessionTitle: "Kubernetes office hours",
      },
    ]);
    expect((await call(owner, "GET", "/v1/live-questions/open")).json().questions).toHaveLength(1);
    expect((await call(otherTrainer, "GET", "/v1/live-questions/open")).json().questions).toEqual([]);
    expect((await call(learner, "GET", "/v1/live-questions/open")).statusCode).toBe(403);

    // Followed up after the end: into the same conversation.
    expect((await status(later, { status: "answered", answer: "Dual-stack works since 1.23." })).statusCode).toBe(200);
    expect((await call(instructor, "GET", "/v1/live-questions/open")).json().questions).toEqual([]);
    const after = (await call(learner2, "GET", `/v1/inbox/${conv!.id}`)).json();
    expect(after.messages.map((m: { body: string }) => m.body)).toEqual([
      "❓ Which CNI do you use?\n\nCilium.",
      "❓ What about IPv6?\n\nDual-stack works since 1.23.",
    ]);
    expect(await inbox(learner)).toHaveLength(1);
  });
});

describe("breakouts", () => {
  it("assigns present attendees evenly, keeps the host in the main room, and closes cleanly", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const people = [
      learner,
      await addUser(ctx.app, owner, "student"),
      await addUser(ctx.app, owner, "student"),
      await addUser(ctx.app, owner, "student"),
    ];
    const absent = await addUser(ctx.app, owner, "student");
    for (const u of [...people, absent]) await join(u, session.id);
    // Presence on the session channel is what "in the room" means; `absent` joined earlier but left.
    const topic = topics.session(owner.user.tenantId, session.id);
    for (const u of [instructor, ...people])
      await ctx.services.hub.join(topic, `conn-${u.user.id}`, { userId: u.user.id, name: u.user.name }, false);

    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/breakouts`, { rooms: 2 })).statusCode).toBe(
      403,
    );
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/breakouts`, { rooms: 2 })).statusCode).toBe(
      200,
    );
    const state = await join(instructor, session.id);
    expect(state.session.breakoutsOpen).toBe(true);
    const rooms = new Map(state.participants.map((p) => [p.userId, p.breakoutRoom]));
    expect(rooms.get(instructor.user.id)).toBeNull();
    expect(rooms.get(absent.user.id)).toBeNull();
    const counts = [1, 2].map((r) => people.filter((u) => rooms.get(u.user.id) === r).length);
    expect(counts).toEqual([2, 2]);

    expect((await call(instructor, "DELETE", `/v1/live-sessions/${session.id}/breakouts`)).statusCode).toBe(200);
    const after = await join(instructor, session.id);
    expect(after.session.breakoutsOpen).toBe(false);
    expect(after.participants.every((p) => p.breakoutRoom === null)).toBe(true);
  });

  it("spreads people evenly in a random order", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const rooms = assignRooms(ids, 2, () => 0.5);
    expect([...rooms.values()].filter((r) => r === 1)).toHaveLength(3);
    expect([...rooms.values()].filter((r) => r === 2)).toHaveLength(2);
    expect(new Set(rooms.keys())).toEqual(new Set(ids));
  });
});

describe("recording", () => {
  it("turns a browser-style WebM recording into a processed course video", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const session = (
      await call(owner, "POST", "/v1/live-sessions", {
        title: "Ingress deep dive",
        scheduledStart: inHour(),
        courseId: course.id,
        recordingMode: "manual",
      })
    ).json().session;
    await join(owner, session.id);
    await call(owner, "POST", `/v1/live-sessions/${session.id}/start`);
    // The host agrees to being recorded and turns the recording on (ADR 0309).
    await call(owner, "PUT", `/v1/live-sessions/${session.id}/recording-consent`, {
      agreed: true,
      version: LIVE_RECORDING_CONSENT.version,
    });
    expect(
      (await call(owner, "POST", `/v1/live-sessions/${session.id}/recording-state`, { recording: true })).statusCode,
    ).toBe(200);
    await call(owner, "POST", `/v1/live-sessions/${session.id}/end`);

    // `-live 1` omits duration and cues, like MediaRecorder output.
    const path = joinPath(tmpdir(), `academy-live-recording-${process.pid}.webm`);
    await generate([
      "-hide_banner",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=320x240:rate=15:duration=4",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=330:duration=4",
      "-c:v",
      "libvpx",
      "-deadline",
      "realtime",
      "-c:a",
      "libopus",
      "-live",
      "1",
      "-f",
      "webm",
      path,
    ]);
    const body = await readFile(path);
    await rm(path, { force: true });
    const upload = await ctx.app.inject({
      method: "PUT",
      url: `/v1/live-sessions/${session.id}/recording`,
      headers: { ...bearer(owner.token), "content-type": "video/webm;codecs=vp8,opus" },
      payload: body,
    });
    expect(upload.statusCode).toBe(202);
    const { videoAssetId, learningObjectId } = upload.json();
    const again = await ctx.app.inject({
      method: "PUT",
      url: `/v1/live-sessions/${session.id}/recording`,
      headers: { ...bearer(owner.token), "content-type": "video/webm" },
      payload: body,
    });
    expect(again.statusCode).toBe(409);

    await drain(pipelineFor(ctx.services));
    const video = (await call(owner, "GET", `/v1/videos/${videoAssetId}`)).json().video;
    expect(video).toMatchObject({ status: "ready", height: 240 });
    expect(video.durationMs).toBeGreaterThan(3500);

    const detail = (await call(owner, "GET", `/v1/courses/${course.id}`)).json().course;
    const recordings = detail.modules.find((m: { title: string }) => m.title === "Live session recordings");
    expect(recordings.learningObjects).toEqual([
      expect.objectContaining({
        id: learningObjectId,
        title: "Ingress deep dive (recording)",
        durationSeconds: 4,
        content: { videoAssetId, liveSessionId: session.id, checkpoints: [] },
      }),
    ]);
    const list = (await call(owner, "GET", "/v1/live-sessions")).json().sessions;
    expect(list.find((s: { id: string }) => s.id === session.id).recordingLearningObjectId).toBe(learningObjectId);
    expect(await outbox(owner.user.tenantId, "session.recorded")).toHaveLength(1);
  }, 60_000);

  it("only lets moderators upload, and only video", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const put = (u: AuthResponse, type: string) =>
      ctx.app.inject({
        method: "PUT",
        url: `/v1/live-sessions/${session.id}/recording`,
        headers: { ...bearer(u.token), "content-type": type },
        payload: Buffer.from("x"),
      });
    expect((await put(learner, "video/webm")).statusCode).toBe(403);
    expect((await put(instructor, "text/plain")).statusCode).toBe(415);
  });
});
