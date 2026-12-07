import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type {
  AuthResponse,
  ConversationDetail,
  PlatformConversationDetail,
  PlatformConversationSummary,
  TicketSummary,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { hashPassword } from "../src/auth/passwords.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

const PASSWORD = "Platform pass phrase 7!";

async function platformMember(role: "admin" | "support") {
  const email = `${role}-${randomBytes(4).toString("hex")}@platform.test`;
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, ${`Pat ${role}`}, ${await hashPassword(PASSWORD)}, now()) returning id
  `;
  const session = (
    await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password: PASSWORD } })
  ).json() as AuthResponse;
  return { accountId: a!.id, token: session.token };
}

const queueOf = async (ticketId: string) =>
  (await ctx.services.sql<{ queue: string }[]>`select queue from support_tickets where id = ${ticketId}`)[0]?.queue;

/** A conversation the platform's team starts with someone, as the admin console writes it. */
async function teamWrites(by: string, to: string, subject: string, body: string) {
  const { sql, kms } = ctx.services;
  const [c] = await sql<{ id: string }[]>`
    insert into platform_conversations (account_id, subject, started_by) values (${to}, ${kms.sealSecret(subject)}, ${by}) returning id`;
  await sql`insert into platform_messages (conversation_id, author_account_id, from_team, body) values (${c!.id}, ${by}, true, ${kms.sealSecret(body)})`;
  await sql`update platform_conversations set last_message_at = now(), team_read_at = now() where id = ${c!.id}`;
  return c!.id;
}

const accountOf = async (userId: string) =>
  (await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${userId}`)[0]!.accountId;

describe("messages", () => {
  it("let learners write to colleagues, block them and report them", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    // Colleagues in the organisation find each other (Contacts).
    expect((await call("GET", "/v1/inbox/people", ana.token)).json().people.map((p: { id: string }) => p.id)).toContain(
      ben.user.id,
    );
    const started = await call("POST", "/v1/inbox", ana.token, {
      recipientIds: [ben.user.id],
      subject: "Notes",
      body: "Want my notes?",
    });
    expect(started.statusCode).toBe(201);
    const id = started.json().id as string;
    const thread = (await call("GET", `/v1/inbox/${id}`, ben.token)).json() as ConversationDetail;
    const messageId = thread.messages[0]!.id;

    // Ben reports the message: a ticket for the organisation's administrators.
    const reported = await call("POST", `/v1/inbox/messages/${messageId}/report`, ben.token, { reason: "Spam" });
    expect(reported.statusCode).toBe(201);
    const tickets = (await call("GET", "/v1/tickets?scope=organisation&status=all", owner.token)).json()
      .tickets as TicketSummary[];
    expect(tickets.find((t) => t.id === reported.json().ticketId)).toMatchObject({
      category: "report",
      priority: "high",
      queue: "organisation",
    });
    expect((await call("POST", `/v1/inbox/messages/${messageId}/report`, ana.token, {})).json().error).toBe(
      "own_message",
    );
    // Reporting it again adds to that ticket instead of filing another one.
    const again = await call("POST", `/v1/inbox/messages/${messageId}/report`, ben.token, { reason: "Still spam" });
    expect(again.statusCode).toBe(200);
    expect(again.json().ticketId).toBe(reported.json().ticketId);
    const [count] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from support_ticket_messages where ticket_id = ${reported.json().ticketId}`;
    expect(count!.n).toBe(2);

    // Ben blocks Ana: her messages disappear for him, and she can't start a new conversation with him.
    expect((await call("POST", "/v1/inbox/blocks", ben.token, { userId: ana.user.id })).statusCode).toBe(204);
    await call("POST", `/v1/inbox/${id}/messages`, ana.token, { body: "Hello?" });
    const hidden = (await call("GET", `/v1/inbox/${id}`, ben.token)).json() as ConversationDetail;
    expect(hidden.messages).toHaveLength(0);
    expect(hidden.blocked).toEqual([ana.user.id]);
    expect((await call("GET", "/v1/inbox/unread", ben.token)).json().unread).toBe(0);
    expect(
      (await call("POST", "/v1/inbox", ana.token, { recipientIds: [ben.user.id], subject: "Again", body: "x" })).json()
        .error,
    ).toBe("blocked");
    expect((await call("GET", "/v1/inbox/blocks", ben.token)).json().blocked).toEqual([
      { id: ana.user.id, name: ana.user.name },
    ]);
    // Administrators can't be blocked.
    expect((await call("POST", "/v1/inbox/blocks", ben.token, { userId: owner.user.id })).json().error).toBe(
      "cannot_block",
    );
    // Unblocked, the messages are back.
    expect((await call("DELETE", `/v1/inbox/blocks/${ana.user.id}`, ben.token)).statusCode).toBe(204);
    expect(((await call("GET", `/v1/inbox/${id}`, ben.token)).json() as ConversationDetail).messages).toHaveLength(2);
  });

  it("send reports about administrators to the platform", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const id = (
      await call("POST", "/v1/inbox", owner.token, {
        recipientIds: [ana.user.id],
        subject: "Hello",
        body: "Rude words",
      })
    ).json().id as string;
    const messageId = ((await call("GET", `/v1/inbox/${id}`, ana.token)).json() as ConversationDetail).messages[0]!.id;
    const ticketId = (await call("POST", `/v1/inbox/messages/${messageId}/report`, ana.token, {})).json()
      .ticketId as string;
    expect(await queueOf(ticketId)).toBe("platform");
    // The organisation's administrators don't get it.
    const theirs = (await call("GET", "/v1/tickets?scope=organisation&status=all", owner.token)).json()
      .tickets as TicketSummary[];
    expect(theirs.some((t) => t.id === ticketId)).toBe(false);
  });

  it("let people read and answer what the platform's team wrote to them", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const support = await platformMember("support");
    const anaAccount = await accountOf(ana.user.id);
    const id = await teamWrites(support.accountId, anaAccount, "Your ticket", "Which browser do you use?");

    expect((await call("GET", "/v1/platform-messages/unread", ana.token)).json().unread).toBe(1);
    const mine = (await call("GET", "/v1/platform-messages", ana.token)).json()
      .conversations as PlatformConversationSummary[];
    expect(mine).toMatchObject([
      { id, subject: "Your ticket", unread: 1, lastMessage: { fromTeam: true, preview: "Which browser do you use?" } },
    ]);
    const read = (await call("GET", `/v1/platform-messages/${id}`, ana.token)).json() as PlatformConversationDetail;
    expect(read.messages.map((m) => m.body)).toEqual(["Which browser do you use?"]);
    expect((await call("GET", "/v1/platform-messages/unread", ana.token)).json().unread).toBe(0);

    expect((await call("POST", `/v1/platform-messages/${id}`, ana.token, { body: "Firefox" })).statusCode).toBe(201);
    const [answer] = await ctx.services.sql<{ fromTeam: boolean; authorAccountId: string }[]>`
      select from_team, author_account_id from platform_messages where conversation_id = ${id} order by created_at desc limit 1`;
    expect(answer).toMatchObject({ fromTeam: false, authorAccountId: anaAccount });
    // The person's conversations stay theirs.
    const other = await addUser(ctx.app, owner, "student");
    expect((await call("GET", `/v1/platform-messages/${id}`, other.token)).statusCode).toBe(404);

    // A message from the team can be reported to the platform.
    const report = await call(
      "POST",
      `/v1/platform-messages/${id}/messages/${read.messages[0]!.id}/report`,
      ana.token,
      { reason: "Not from the platform?" },
    );
    expect(report.statusCode).toBe(201);
    expect(await queueOf(report.json().ticketId)).toBe("platform");
  });
});
