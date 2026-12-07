import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { topics, type ConversationDetail, type InboxEvent, type ServerMessage } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Typing and read in the organisation's inbox, for every participant (ADR 0424). */
let ctx: TestContext;
let url: string;
beforeAll(async () => {
  ctx = await createTestApp();
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  url = `${address.replace("http", "ws")}/v1/realtime`;
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "DELETE", path: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(token), ...(payload && { payload }) });

/** Records every frame from the gateway and lets the test wait for one. */
class Client {
  readonly frames: ServerMessage[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on("message", (raw) => this.frames.push(JSON.parse(raw.toString()) as ServerMessage));
  }

  /** Signed in and following its own user topic, where the inbox's events arrive. */
  static async connect(person: { token: string; user: { id: string; tenantId: string } }): Promise<Client> {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const c = new Client(ws);
    c.send({ op: "auth", token: person.token });
    await c.next((m) => m.op === "ready");
    c.send({ op: "subscribe", topic: topics.user(person.user.tenantId, person.user.id) });
    await c.next((m) => m.op === "subscribed");
    return c;
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async next(pred: (m: ServerMessage) => boolean, timeout = 3000): Promise<ServerMessage> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const i = this.frames.findIndex(pred);
      if (i >= 0) return this.frames.splice(i, 1)[0]!;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timed out; received ${JSON.stringify(this.frames)}`);
  }

  event(kind: InboxEvent["kind"], conversationId: string): Promise<InboxEvent> {
    return this.next(
      (m) =>
        m.op === "message" &&
        (m.data as InboxEvent).kind === kind &&
        (m.data as InboxEvent).conversationId === conversationId,
    ).then((m) => (m as Extract<ServerMessage, { op: "message" }>).data as InboxEvent);
  }

  /** Whether an event of this kind came, after waiting a little for one that shouldn't. */
  async heard(kind: InboxEvent["kind"], conversationId: string): Promise<boolean> {
    await new Promise((r) => setTimeout(r, 300));
    return this.frames.some(
      (m) =>
        m.op === "message" &&
        (m.data as InboxEvent).kind === kind &&
        (m.data as InboxEvent).conversationId === conversationId,
    );
  }

  /** Waits until the gateway handled everything sent before (frames are handled in order). */
  async settled() {
    this.send({ op: "ping" });
    await this.next((m) => m.op === "pong");
  }

  close() {
    this.ws.close();
  }
}

async function threeColleagues() {
  const owner = await signup(ctx.app);
  const ana = await addUser(ctx.app, owner, "student");
  const ben = await addUser(ctx.app, owner, "student");
  const carl = await addUser(ctx.app, owner, "student");
  return { owner, ana, ben, carl };
}

describe("typing and read between members", () => {
  it("reach the conversation's other members only", async () => {
    const { ana, ben, carl } = await threeColleagues();
    const id = (
      await call("POST", "/v1/inbox", ana.token, {
        recipientIds: [ben.user.id],
        subject: "Notes",
        body: "Want my notes?",
      })
    ).json().id as string;
    const a = await Client.connect(ana);
    const b = await Client.connect(ben);
    const c = await Client.connect(carl);
    try {
      // Ana types: Ben sees her name; she hears nothing of her own typing, Carl (not in it) nothing at all.
      a.send({ op: "typing", conversationId: id, scope: "inbox" });
      expect(await b.event("inbox_typing", id)).toEqual({
        kind: "inbox_typing",
        conversationId: id,
        userId: ana.user.id,
        name: ana.user.name,
      });
      expect(await a.heard("inbox_typing", id)).toBe(false);
      expect(await c.heard("inbox_typing", id)).toBe(false);

      // Carl can't type into a conversation he isn't in.
      c.send({ op: "typing", conversationId: id, scope: "inbox" });
      expect(await c.next((m) => m.op === "error")).toMatchObject({ code: "forbidden" });
      expect(await b.heard("inbox_typing", id)).toBe(false);

      // Before Ben opens it, Ana sees no "Read" from him.
      expect(((await call("GET", `/v1/inbox/${id}`, ana.token)).json() as ConversationDetail).readBy).toEqual([]);

      // Ben opens it: Ana's page hears at once, and the conversation says when.
      expect((await call("GET", `/v1/inbox/${id}`, ben.token)).statusCode).toBe(200);
      const read = await a.event("inbox_read", id);
      expect(read).toMatchObject({ kind: "inbox_read", conversationId: id, userId: ben.user.id });
      expect(await c.heard("inbox_read", id)).toBe(false);
      const seen = (await call("GET", `/v1/inbox/${id}`, ana.token)).json() as ConversationDetail;
      expect(seen.readBy).toEqual([
        { userId: ben.user.id, at: (read as Extract<InboxEvent, { kind: "inbox_read" }>).at },
      ]);
      // Ben in turn sees Ana read it (she just opened it), not himself.
      expect(
        ((await call("GET", `/v1/inbox/${id}`, ben.token)).json() as ConversationDetail).readBy.map((r) => r.userId),
      ).toEqual([ana.user.id]);
      // Opening it again with nothing new tells nobody (pages that load on every event don't set each other off).
      expect(await a.heard("inbox_read", id)).toBe(false);
      // A new message from Ana, and Ben reads again: Ana hears it.
      await call("POST", `/v1/inbox/${id}/messages`, ana.token, { body: "Here they are." });
      await call("GET", `/v1/inbox/${id}`, ben.token);
      expect(await a.event("inbox_read", id)).toMatchObject({ userId: ben.user.id });
    } finally {
      a.close();
      b.close();
      c.close();
    }
  });

  it("work in conversations of several people, between learners and staff alike", async () => {
    const { owner, ana, ben } = await threeColleagues();
    const trainer = await addUser(ctx.app, owner, "trainer");
    const id = (
      await call("POST", "/v1/inbox", trainer.token, {
        recipientIds: [ana.user.id, ben.user.id],
        subject: "Group work",
        body: "Who takes part 2?",
      })
    ).json().id as string;
    const t = await Client.connect(trainer);
    const a = await Client.connect(ana);
    const b = await Client.connect(ben);
    try {
      b.send({ op: "typing", conversationId: id, scope: "inbox" });
      expect(await t.event("inbox_typing", id)).toMatchObject({ userId: ben.user.id });
      expect(await a.event("inbox_typing", id)).toMatchObject({ userId: ben.user.id });

      await call("GET", `/v1/inbox/${id}`, ana.token);
      expect(await t.event("inbox_read", id)).toMatchObject({ userId: ana.user.id });
      expect(await b.event("inbox_read", id)).toMatchObject({ userId: ana.user.id });
      const forTrainer = (await call("GET", `/v1/inbox/${id}`, trainer.token)).json() as ConversationDetail;
      expect(forTrainer.readBy.map((r) => r.userId)).toEqual([ana.user.id]);
    } finally {
      t.close();
      a.close();
      b.close();
    }
  });

  it("stay away from someone who blocked the other", async () => {
    const { ana, ben } = await threeColleagues();
    const id = (
      await call("POST", "/v1/inbox", ana.token, { recipientIds: [ben.user.id], subject: "Hi", body: "Hello" })
    ).json().id as string;
    await call("GET", `/v1/inbox/${id}`, ben.token);
    expect(
      ((await call("GET", `/v1/inbox/${id}`, ana.token)).json() as ConversationDetail).readBy.map((r) => r.userId),
    ).toEqual([ben.user.id]);

    // Ben blocks Ana: her typing no longer reaches him, and she no longer sees him read.
    expect((await call("POST", "/v1/inbox/blocks", ben.token, { userId: ana.user.id })).statusCode).toBe(204);
    const a = await Client.connect(ana);
    const b = await Client.connect(ben);
    try {
      a.send({ op: "typing", conversationId: id, scope: "inbox" });
      await a.settled();
      expect(await b.heard("inbox_typing", id)).toBe(false);
      await call("GET", `/v1/inbox/${id}`, ben.token);
      expect(await a.heard("inbox_read", id)).toBe(false);
      expect(((await call("GET", `/v1/inbox/${id}`, ana.token)).json() as ConversationDetail).readBy).toEqual([]);
      // Ana still sees Ben type: he only keeps her away from himself.
      b.send({ op: "typing", conversationId: id, scope: "inbox" });
      expect(await a.event("inbox_typing", id)).toMatchObject({ userId: ben.user.id });
    } finally {
      a.close();
      b.close();
    }
  });

  it("keep the platform's conversations as they were: typing without a scope stays there", async () => {
    const { ana, ben } = await threeColleagues();
    const id = (
      await call("POST", "/v1/inbox", ana.token, { recipientIds: [ben.user.id], subject: "Hi", body: "Hello" })
    ).json().id as string;
    const a = await Client.connect(ana);
    try {
      // Without `scope` the id is looked up among the platform's conversations, where it isn't.
      a.send({ op: "typing", conversationId: id });
      expect(await a.next((m) => m.op === "error")).toMatchObject({ code: "not_found" });
    } finally {
      a.close();
    }
  });
});
