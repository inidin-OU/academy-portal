import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import { topics, type AuthResponse, type PlatformMessageEvent, type ServerMessage } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { hashPassword } from "../src/auth/passwords.js";

let ctx: TestContext;
let url: string;
beforeAll(async () => {
  ctx = await createTestApp();
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  url = `${address.replace("http", "ws")}/v1/realtime`;
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST", path: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(token), ...(payload && { payload }) });

/** Records every frame from the gateway and lets the test wait for one. */
class Client {
  readonly frames: ServerMessage[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on("message", (raw) => this.frames.push(JSON.parse(raw.toString()) as ServerMessage));
  }

  static async connect(token: string): Promise<Client> {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const c = new Client(ws);
    c.send({ op: "auth", token });
    await c.next((m) => m.op === "ready");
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

  async subscribe(topic: string) {
    this.send({ op: "subscribe", topic });
    return this.next((m) => (m.op === "subscribed" && m.topic === topic) || m.op === "error");
  }

  /** The next event about conversations with the platform's team. */
  event(kind: PlatformMessageEvent["kind"], conversationId: string): Promise<PlatformMessageEvent> {
    return this.next(
      (m) =>
        m.op === "message" &&
        (m.data as PlatformMessageEvent).kind === kind &&
        (m.data as PlatformMessageEvent).conversationId === conversationId,
    ).then((m) => (m as Extract<ServerMessage, { op: "message" }>).data as PlatformMessageEvent);
  }

  close() {
    this.ws.close();
  }
}

const PASSWORD = "Platform pass phrase 7!";

/** A member of the platform's team, signed in without an organisation. */
async function platformMember(role: "admin" | "support") {
  const email = `${role}-${randomBytes(4).toString("hex")}@platform.test`;
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, ${`Pat ${role}`}, ${await hashPassword(PASSWORD)}, now()) returning id
  `;
  const session = (
    await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password: PASSWORD } })
  ).json() as AuthResponse;
  expect(session.kind).toBe("account");
  return { accountId: a!.id, token: session.token };
}

const accountOf = async (userId: string) =>
  (await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${userId}`)[0]!.accountId;

/** A conversation the platform's team starts with someone, as the admin console writes it. */
async function teamWrites(by: string, to: string, subject: string, body: string) {
  const { sql, kms } = ctx.services;
  const [c] = await sql<{ id: string }[]>`
    insert into platform_conversations (account_id, subject, started_by) values (${to}, ${kms.sealSecret(subject)}, ${by}) returning id`;
  await sql`insert into platform_messages (conversation_id, author_account_id, from_team, body) values (${c!.id}, ${by}, true, ${kms.sealSecret(body)})`;
  await sql`update platform_conversations set last_message_at = now(), team_read_at = now() where id = ${c!.id}`;
  return c!.id;
}

describe("live platform messages", () => {
  it("let sessions follow their own account only; the team's topic is gone", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const anaAccount = await accountOf(ana.user.id);
    const support = await platformMember("support");
    const team = await Client.connect(support.token);
    const person = await Client.connect(ana.token);
    try {
      // A session without an organisation connects, for the topics outside organisations only.
      expect(await team.subscribe(topics.account(support.accountId))).toMatchObject({ op: "subscribed" });
      expect(await team.subscribe(topics.account(anaAccount))).toMatchObject({ op: "error", code: "forbidden" });
      expect(await team.subscribe(topics.activity(owner.user.tenantId))).toMatchObject({
        op: "error",
        code: "forbidden",
      });
      // The team works in the admin console: nobody follows the team's topic here.
      expect(await team.subscribe(topics.platformMessages())).toMatchObject({ op: "error", code: "forbidden" });
      // Someone in an organisation follows their own account.
      expect(await person.subscribe(topics.account(anaAccount))).toMatchObject({ op: "subscribed" });
      expect(await person.subscribe(topics.platformMessages())).toMatchObject({ op: "error", code: "forbidden" });
    } finally {
      team.close();
      person.close();
    }
  });

  it("bring the person's reading and answers to their other pages at once", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const anaAccount = await accountOf(ana.user.id);
    const support = await platformMember("support");
    const person = await Client.connect(ana.token);
    const other = await Client.connect(ben.token);
    try {
      await person.subscribe(topics.account(anaAccount));
      const id = await teamWrites(support.accountId, anaAccount, "Your ticket", "Which browser do you use?");

      // Ana opens it on one page: her other pages see it was read.
      await call("GET", `/v1/platform-messages/${id}`, ana.token);
      expect(await person.event("platform_read", id)).toMatchObject({
        kind: "platform_read",
        conversationId: id,
        side: "person",
      });

      // Typing in her own conversation is fine; in someone else's it is refused.
      person.send({ op: "typing", conversationId: id });
      other.send({ op: "typing", conversationId: id });
      expect(await other.next((m) => m.op === "error")).toMatchObject({ code: "forbidden" });

      // Her answer reaches her other pages.
      await call("POST", `/v1/platform-messages/${id}`, ana.token, { body: "Firefox" });
      expect(await person.event("platform_message", id)).toEqual({
        kind: "platform_message",
        conversationId: id,
        fromTeam: false,
      });
      expect(person.frames.some((m) => m.op === "error")).toBe(false);
    } finally {
      person.close();
      other.close();
    }
  });
});
