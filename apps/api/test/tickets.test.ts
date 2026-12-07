import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse, TicketDetail, TicketSummary } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { hashPassword } from "../src/auth/passwords.js";
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://web.example" });
});

/** The ticket mails the console is asked to send (its outbox, ADR 0457): kind and news, in order. */
const outbox = async (ticketId: string) =>
  (
    await ctx.services.sql<{ kind: string; news: string | null }[]>`
    select kind, news from platform.ticket_mail_outbox where ticket_id = ${ticketId} order by id`
  ).map((r) => (r.news ? `${r.kind}:${r.news}` : r.kind));
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const PASSWORD = "Platform pass phrase 7!";

/**
 * Someone of the console's support team (ADR 0450): a row of the console's `support_team` (the tests'
 * stand-in, global-setup.ts), and a platform account of the same address, which handles nothing here.
 */
async function platformMember(role: "admin" | "support") {
  const email = `${role}-${randomBytes(4).toString("hex")}@platform.test`;
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, ${`Pat ${role}`}, ${await hashPassword(PASSWORD)}, now()) returning id
  `;
  await ctx.services
    .sql`insert into support_team (staff_id, email, name) values (gen_random_uuid(), ${email}, ${`Pat ${role}`})`;
  const session = (
    await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password: PASSWORD } })
  ).json() as AuthResponse;
  return { accountId: a!.id, email, token: session.token };
}

const open = async (token: string, subject = "The video doesn't play") => {
  const res = await call("POST", "/v1/tickets", token, {
    subject,
    category: "problem",
    body: "It stops after a minute.",
    context: { page: "/learn/x" },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { ticket: TicketDetail; messageId: string };
};
const list = async (token: string, scope: string, status = "all") =>
  (await call("GET", `/v1/tickets?scope=${scope}&status=${status}`, token)).json().tickets as TicketSummary[];

describe("support tickets", () => {
  it("tells the console's database setup that this version calls its ticket functions, beside wave 2a's note (migration 0498)", async () => {
    const [row] = await ctx.services.sql<
      { note: string | null }[]
    >`select obj_description('public.schema_migrations'::regclass, 'pg_class') as note`;
    expect(row?.note).toMatch(/academy-portal platform-schema/);
    expect(row?.note).toMatch(/platform-schema-2a/);
    expect(row?.note).toMatch(/tickets-in-console/);
  });

  it("send members to their organisation, which can hand them on to the platform", async () => {
    const owner = await signup(ctx.app);
    const member = await addUser(ctx.app, owner, "student");
    const support = await platformMember("support");

    const { ticket } = await open(member.token);
    expect(ticket).toMatchObject({ queue: "organisation", status: "new", access: { reporter: true, handler: null } });
    // The console tells the organisation's administrators (its ticket mails).
    expect(await outbox(ticket.id)).toEqual(["ticket_new"]);
    expect((await list(owner.token, "organisation")).some((t) => t.id === ticket.id)).toBe(true);

    // The organisation answers, writes a note the member doesn't see, and sets the status.
    await call("POST", `/v1/tickets/${ticket.id}/messages`, owner.token, { body: "Which browser do you use?" });
    await call("POST", `/v1/tickets/${ticket.id}/messages`, owner.token, {
      body: "Probably the HLS bug.",
      internal: true,
    });
    await call("PATCH", `/v1/tickets/${ticket.id}`, owner.token, {
      status: "waiting",
      priority: "high",
      assigneeAccountId: await assignees(owner.token, ticket.id),
    });
    const seen = (await call("GET", `/v1/tickets/${ticket.id}`, member.token)).json().ticket as TicketDetail;
    expect(seen.messages.map((m) => m.body)).toEqual(["It stops after a minute.", "Which browser do you use?"]);
    expect(seen).toMatchObject({ status: "waiting", priority: "high" });
    expect(seen.events.map((e) => e.kind)).toEqual(["opened", "status", "status", "priority", "assigned"]);
    // The member hears of the answer and of the new status.
    expect(await outbox(ticket.id)).toEqual(["ticket_new", "ticket_update:reply", "ticket_update:status"]);
    // A member can't handle their own ticket.
    expect((await call("PATCH", `/v1/tickets/${ticket.id}`, member.token, { priority: "urgent" })).statusCode).toBe(
      403,
    );
    expect(
      (await call("POST", `/v1/tickets/${ticket.id}/messages`, member.token, { body: "x", internal: true })).statusCode,
    ).toBe(403);

    // The member's answer brings it back.
    await call("POST", `/v1/tickets/${ticket.id}/messages`, member.token, { body: "Firefox." });
    expect(((await call("GET", `/v1/tickets/${ticket.id}`, owner.token)).json().ticket as TicketDetail).status).toBe(
      "open",
    );

    // Handed on: the platform's team hears of it, with its page in the admin console; the organisation still reads it.
    const escalated = (await call("POST", `/v1/tickets/${ticket.id}/escalate`, owner.token)).json()
      .ticket as TicketDetail;
    expect(escalated).toMatchObject({
      queue: "platform",
      escalated: true,
      status: "new",
      assignee: null,
      access: { handler: null, readOnly: true },
    });
    expect((await outbox(ticket.id)).at(-1)).toBe("ticket_new");
    expect((await call("POST", `/v1/tickets/${ticket.id}/messages`, owner.token, { body: "more" })).statusCode).toBe(
      403,
    );
    // The team works in the admin console: in the portal's pages it handles nothing.
    expect((await call("GET", "/v1/tickets?scope=platform", support.token)).statusCode).toBe(403);
    expect((await call("GET", `/v1/tickets/${ticket.id}`, support.token)).statusCode).toBe(404);
    // The note went along; the team's own notes (written in the console) stay hidden from the organisation.
    const [note] = await ctx.services.sql<
      { internal: boolean }[]
    >`select internal from support_ticket_messages where ticket_id = ${ticket.id} and body = 'Probably the HLS bug.'`;
    expect(note).toMatchObject({ internal: true });
    await ctx.services.sql`
      insert into support_ticket_messages (ticket_id, author_account_id, side, body, internal) values (${ticket.id}, ${support.accountId}, 'platform', 'Our note.', true)`;
    expect(
      ((await call("GET", `/v1/tickets/${ticket.id}`, owner.token)).json().ticket as TicketDetail).messages.some(
        (m) => m.body === "Our note.",
      ),
    ).toBe(false);
  });

  it("send administrators straight to the platform", async () => {
    const owner = await signup(ctx.app);
    const support = await platformMember("support");
    const { ticket } = await open(owner.token, "Invoices are missing");
    expect(ticket.queue).toBe("platform");
    expect(support.email).toContain("@platform.test");
    expect(await outbox(ticket.id)).toEqual(["ticket_new"]);
    // Their own ticket isn't in the organisation's queue.
    expect((await list(owner.token, "organisation")).some((t) => t.id === ticket.id)).toBe(false);
    expect((await list(owner.token, "mine")).some((t) => t.id === ticket.id)).toBe(true);
    // The reporter closes it.
    expect(
      (
        (await call("PATCH", `/v1/tickets/${ticket.id}`, owner.token, { status: "closed" })).json()
          .ticket as TicketDetail
      ).status,
    ).toBe("closed");
    expect((await call("POST", `/v1/tickets/${ticket.id}/messages`, owner.token, { body: "again" })).json().error).toBe(
      "ticket_closed",
    );
  });

  it("keeps attachments with the message and its visibility", async () => {
    const owner = await signup(ctx.app);
    const member = await addUser(ctx.app, owner, "student");
    const other = await addUser(ctx.app, owner, "student");
    const { ticket, messageId } = await open(member.token);
    const up = await ctx.app.inject({
      method: "POST",
      url: `/v1/tickets/${ticket.id}/messages/${messageId}/files`,
      headers: {
        ...bearer(member.token),
        "content-type": "application/octet-stream",
        "x-filename": encodeURIComponent("screen shot.png"),
        "x-file-type": "image/png",
      },
      payload: Buffer.from("png-bytes"),
    });
    expect(up.statusCode).toBe(201);
    const file = up.json().file;
    expect(file).toMatchObject({ filename: "screen shot.png", sizeBytes: 9 });
    const got = await ctx.app.inject({
      method: "GET",
      url: `/v1/tickets/${ticket.id}/files/${file.id}`,
      headers: bearer(owner.token),
    });
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe("png-bytes");
    // Nobody else in the organisation sees the ticket or its files.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/tickets/${ticket.id}/files/${file.id}`,
          headers: bearer(other.token),
        })
      ).statusCode,
    ).toBe(404);
    // Only to one's own messages.
    const reply = (await call("POST", `/v1/tickets/${ticket.id}/messages`, owner.token, { body: "Thanks" })).json()
      .messageId;
    const foreign = await ctx.app.inject({
      method: "POST",
      url: `/v1/tickets/${ticket.id}/messages/${reply}/files`,
      headers: { ...bearer(member.token), "content-type": "application/octet-stream", "x-filename": "x.txt" },
      payload: Buffer.from("x"),
    });
    expect(foreign.statusCode).toBe(404);
  });
});

async function assignees(token: string, id: string): Promise<string> {
  const res = (await call("GET", `/v1/tickets/${id}/assignees`, token)).json();
  return res.assignees[0].accountId as string;
}

describe("ticket follow-ups (ADR 0028)", () => {
  it("keep deadlines by priority, take ratings once solved and merge one person's tickets", async () => {
    const owner = await signup(ctx.app);
    const member = await addUser(ctx.app, owner, "student");
    const first = (await open(member.token, "Video one")).ticket;
    const second = (await open(member.token, "Video two")).ticket;
    expect(first.sla).toMatchObject({ overdue: null });
    expect(first.sla.respondBy).not.toBeNull();
    // Opened ten hours ago at normal priority: the first answer (8 h) is overdue.
    await ctx.services.sql`update support_tickets set created_at = now() - interval '10 hours' where id = ${first.id}`;
    expect((await call("GET", `/v1/tickets/${first.id}`, owner.token)).json().ticket.sla.overdue).toBe("response");
    // An answer the reporter sees stops that clock.
    await call("POST", `/v1/tickets/${first.id}/messages`, owner.token, { body: "Looking into it." });
    const answered = (await call("GET", `/v1/tickets/${first.id}`, owner.token)).json().ticket as TicketDetail;
    expect(answered.sla).toMatchObject({ respondBy: null, overdue: null });

    // Rating waits until it is solved, and only the reporter rates.
    expect((await call("POST", `/v1/tickets/${first.id}/rating`, member.token, { stars: 4 })).json().error).toBe(
      "not_rateable",
    );
    await call("PATCH", `/v1/tickets/${first.id}`, owner.token, { status: "resolved" });
    expect((await call("POST", `/v1/tickets/${first.id}/rating`, owner.token, { stars: 4 })).statusCode).toBe(409);
    const rated = (
      await call("POST", `/v1/tickets/${first.id}/rating`, member.token, { stars: 4, comment: "Quick help" })
    ).json().ticket as TicketDetail;
    expect(rated).toMatchObject({ rating: 4, ratingComment: "Quick help" });
    expect(rated.events.at(-1)).toMatchObject({ kind: "rated", value: "4" });

    // The second ticket merges into the first: its messages move over, it closes and points there.
    expect(
      (await call("POST", `/v1/tickets/${second.id}/merge`, member.token, { into: first.number })).statusCode,
    ).toBe(403);
    const merged = (await call("POST", `/v1/tickets/${second.id}/merge`, owner.token, { into: first.number })).json()
      .ticket as TicketDetail;
    expect(merged.id).toBe(first.id);
    expect(merged.messages.map((m) => m.body)).toContain("It stops after a minute.");
    expect(merged.messages.length).toBe(3);
    const left = (await call("GET", `/v1/tickets/${second.id}`, member.token)).json().ticket as TicketDetail;
    expect(left).toMatchObject({ status: "closed", mergedInto: { id: first.id, number: first.number }, messages: [] });
    // Someone else's ticket doesn't take it in.
    const other = await addUser(ctx.app, owner, "student");
    const theirs = (await open(other.token)).ticket;
    const third = (await open(member.token, "Video three")).ticket;
    expect(
      (await call("POST", `/v1/tickets/${third.id}/merge`, owner.token, { into: theirs.number })).json().error,
    ).toBe("not_mergeable");
  });

  it("keep prepared answers per queue", async () => {
    const owner = await signup(ctx.app);
    const member = await addUser(ctx.app, owner, "student");
    const support = await platformMember("support");
    const created = await call("POST", "/v1/ticket-replies", owner.token, {
      queue: "organisation",
      title: "Restart",
      body: "Please restart the browser.",
    });
    expect(created.statusCode).toBe(201);
    expect((await call("GET", "/v1/ticket-replies?queue=organisation", owner.token)).json().replies).toEqual([
      created.json().reply,
    ]);
    // Members and other queues don't see them.
    expect((await call("GET", "/v1/ticket-replies?queue=organisation", member.token)).statusCode).toBe(403);
    // The platform's team keeps its answers in the admin console, not here.
    expect((await call("GET", "/v1/ticket-replies?queue=platform", support.token)).statusCode).toBe(403);
    expect(
      (await call("POST", "/v1/ticket-replies", support.token, { queue: "platform", title: "X", body: "Y" }))
        .statusCode,
    ).toBe(403);
    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/ticket-replies/${created.json().reply.id}?queue=organisation`,
      headers: bearer(owner.token),
    });
    expect(gone.statusCode).toBe(204);
  });
});
