import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { topics, type ServerMessage } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let url: string;

beforeAll(async () => {
  ctx = await createTestApp();
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  url = `${address.replace("http", "ws")}/v1/realtime`;
});
afterAll(() => ctx.close());

/** Minimal test client: records every server frame and lets tests await specific ones. */
class Client {
  readonly messages: ServerMessage[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on("message", (raw) => this.messages.push(JSON.parse(raw.toString()) as ServerMessage));
  }

  static async connect(token?: string): Promise<Client> {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const c = new Client(ws);
    if (token) {
      c.send({ op: "auth", token });
      await c.next((m) => m.op === "ready");
    }
    return c;
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async next<T extends ServerMessage>(pred: (m: ServerMessage) => boolean, timeout = 3000): Promise<T> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const i = this.messages.findIndex(pred);
      if (i >= 0) return this.messages.splice(i, 1)[0] as T;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timed out; received ${JSON.stringify(this.messages)}`);
  }

  async subscribe(topic: string, presence = false) {
    this.send({ op: "subscribe", topic, presence });
    return this.next((m) => (m.op === "subscribed" && m.topic === topic) || m.op === "error");
  }

  close() {
    this.ws.close();
  }
}

describe("realtime gateway", () => {
  it("rejects connections that never authenticate or send a bad token", async () => {
    const c = await Client.connect();
    c.send({ op: "subscribe", topic: "tenant:x/activity" });
    expect(await c.next((m) => m.op === "error")).toMatchObject({ code: "unauthenticated" });
    const closed = new Promise<number>((r) => c.ws.once("close", (code) => r(code)));
    c.send({ op: "auth", token: "not-a-jwt" });
    expect(await closed).toBe(4401);
  });

  it("authorises subscriptions against the token's tenant and user", async () => {
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    const c = await Client.connect(a.token);
    try {
      expect(await c.subscribe(topics.activity(a.user.tenantId))).toMatchObject({ op: "subscribed" });
      expect(await c.subscribe(topics.user(a.user.tenantId, a.user.id))).toMatchObject({ op: "subscribed" });
      expect(await c.subscribe(topics.activity(b.user.tenantId))).toMatchObject({ op: "error", code: "forbidden" });
      expect(await c.subscribe(topics.user(b.user.tenantId, b.user.id))).toMatchObject({
        op: "error",
        code: "forbidden",
      });
      const learner = await addUser(ctx.app, a, "student");
      expect(await c.subscribe(topics.user(a.user.tenantId, learner.user.id))).toMatchObject({
        op: "error",
        code: "forbidden",
      });
      expect(await c.subscribe("tenant:*/activity")).toMatchObject({ op: "error", code: "bad_request" });
    } finally {
      c.close();
    }
  });

  it("only lets learners join course channels of published courses", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);
    const topic = topics.course(owner.user.tenantId, course.id);
    const c = await Client.connect(learner.token);
    try {
      expect(await c.subscribe(topic)).toMatchObject({ op: "error", code: "forbidden" });
      await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
      expect(await c.subscribe(topic)).toMatchObject({ op: "subscribed" });
    } finally {
      c.close();
    }
  });

  it("broadcasts course messages with presence to every subscriber", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);
    await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
    const topic = topics.course(owner.user.tenantId, course.id);

    const o = await Client.connect(owner.token);
    const l = await Client.connect(learner.token);
    try {
      await o.subscribe(topic, true);
      const sub = await l.subscribe(topic, true);
      expect(sub.op === "subscribed" && sub.presence?.map((m) => m.userId).sort()).toEqual(
        [owner.user.id, learner.user.id].sort(),
      );
      expect(
        await o.next((m) => m.op === "presence" && m.event === "join" && m.member.userId === learner.user.id),
      ).toBeDefined();

      l.send({ op: "publish", topic, data: { text: "Is Ingress L7?" } });
      const got = await o.next((m) => m.op === "message");
      expect(got).toMatchObject({
        topic,
        data: { from: { userId: learner.user.id }, data: { text: "Is Ingress L7?" } },
      });

      l.close();
      expect(await o.next((m) => m.op === "presence" && m.event === "leave")).toMatchObject({
        member: { userId: learner.user.id },
      });
    } finally {
      o.close();
      l.close();
    }
  });

  it("delivers once and releases the topic when duplicate subscribes race a disconnect", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    const topic = topics.course(owner.user.tenantId, course.id);
    const c = await Client.connect(owner.token);
    // Both frames arrive before the first one's authorisation query finishes.
    c.send({ op: "subscribe", topic });
    c.send({ op: "subscribe", topic });
    await c.next((m) => m.op === "subscribed");
    await c.next((m) => m.op === "subscribed");
    expect(ctx.services.hub.listenerCount(topic)).toBe(1);

    await ctx.services.hub.publish(topic, { n: 1 });
    await c.next((m) => m.op === "message");
    await new Promise((r) => setTimeout(r, 100));
    expect(c.messages.filter((m) => m.op === "message")).toHaveLength(0);

    c.send({ op: "subscribe", topic: topics.activity(owner.user.tenantId) });
    c.close();
    await expect
      .poll(
        () =>
          ctx.services.hub.listenerCount(topic) + ctx.services.hub.listenerCount(topics.activity(owner.user.tenantId)),
      )
      .toBe(0);
  });

  it("does not let clients publish to server-owned topics", async () => {
    const owner = await signup(ctx.app);
    const topic = topics.activity(owner.user.tenantId);
    const c = await Client.connect(owner.token);
    try {
      await c.subscribe(topic);
      c.send({ op: "publish", topic, data: { text: "fake announcement" } });
      expect(await c.next((m) => m.op === "error")).toMatchObject({ code: "forbidden" });
    } finally {
      c.close();
    }
  });

  it("rate-limits publishing", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    const topic = topics.course(owner.user.tenantId, course.id);
    const c = await Client.connect(owner.token);
    try {
      await c.subscribe(topic);
      for (let i = 0; i < 30; i++) c.send({ op: "publish", topic, data: i });
      expect(await c.next((m) => m.op === "error")).toMatchObject({ code: "rate_limited" });
    } finally {
      c.close();
    }
  });

  describe("live session channels", () => {
    async function liveRoom() {
      const owner = await signup(ctx.app);
      const learner = await addUser(ctx.app, owner, "student");
      const session = (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/live-sessions",
          headers: bearer(owner.token),
          payload: { title: "Live", scheduledStart: new Date(Date.now() + 60_000).toISOString() },
        })
      ).json().session;
      return { owner, learner, session, topic: topics.session(owner.user.tenantId, session.id) };
    }

    it("relays WebRTC signals only between participants present in the session", async () => {
      const { owner, learner, session, topic } = await liveRoom();
      const outsider = await addUser(ctx.app, owner, "student");
      const a = await Client.connect(owner.token);
      const b = await Client.connect(learner.token);
      const c = await Client.connect(outsider.token);
      try {
        await b.subscribe(topics.user(owner.user.tenantId, learner.user.id));
        await c.subscribe(topics.user(owner.user.tenantId, outsider.user.id));
        const signal = { type: "description", description: { type: "offer", sdp: "v=0" } };

        // Not in the room yet: refused.
        a.send({ op: "signal", sessionId: session.id, to: learner.user.id, data: signal });
        expect(await a.next((m) => m.op === "error")).toMatchObject({ code: "forbidden" });

        await a.subscribe(topic, true);
        // Recipient not present: refused, so signals cannot reach arbitrary users.
        a.send({ op: "signal", sessionId: session.id, to: outsider.user.id, data: signal });
        expect(await a.next((m) => m.op === "error")).toMatchObject({ code: "not_found" });

        await b.subscribe(topic, true);
        a.send({ op: "signal", sessionId: session.id, to: learner.user.id, data: signal });
        expect(
          await b.next((m) => m.op === "message" && (m.data as { kind?: string }).kind === "signal"),
        ).toMatchObject({
          data: { kind: "signal", sessionId: session.id, from: owner.user.id, data: signal },
        });
        await new Promise((r) => setTimeout(r, 100));
        expect(c.messages.filter((m) => m.op === "message")).toEqual([]);
      } finally {
        a.close();
        b.close();
        c.close();
      }
    });

    it("accepts reactions but no other client-authored session events", async () => {
      const { owner, learner, topic } = await liveRoom();
      const a = await Client.connect(owner.token);
      const b = await Client.connect(learner.token);
      try {
        await a.subscribe(topic);
        await b.subscribe(topic);
        b.send({ op: "publish", topic, data: { kind: "reaction", emoji: "👏" } });
        expect(await a.next((m) => m.op === "message")).toMatchObject({
          data: { kind: "reaction", emoji: "👏", from: { userId: learner.user.id } },
        });
        b.send({ op: "publish", topic, data: { kind: "chat", message: { text: "spoofed" } } });
        expect(await b.next((m) => m.op === "error")).toMatchObject({ code: "bad_request" });
        b.send({ op: "publish", topic, data: { kind: "reaction", emoji: "<script>" } });
        expect(await b.next((m) => m.op === "error")).toMatchObject({ code: "bad_request" });
      } finally {
        a.close();
        b.close();
      }
    });

    it("keeps session channels tenant-scoped", async () => {
      const { topic } = await liveRoom();
      const other = await signup(ctx.app);
      const c = await Client.connect(other.token);
      try {
        expect(await c.subscribe(topic)).toMatchObject({ op: "error", code: "forbidden" });
      } finally {
        c.close();
      }
    });
  });
});
