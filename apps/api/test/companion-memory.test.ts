import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CompanionMemory, CompanionMemoryView, MentorStreamEvent } from "@academy/contracts";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { CompanionJobs } from "../src/companion/memory.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (
  who: { token: string },
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

const events = (body: string): MentorStreamEvent[] =>
  body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);

async function say(user: AuthResponse, text: string, conversationId?: string) {
  const id =
    conversationId ?? ((await call(user, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string);
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  const all = events(res.body);
  const noted = all.find((e): e is Extract<MentorStreamEvent, { type: "memory" }> => e.type === "memory");
  return { id, noted: noted?.memories ?? [], done: all.find((e) => e.type === "done") };
}

const memory = async (user: AuthResponse) =>
  (await call(user, "GET", "/v1/companion/memory")).json() as CompanionMemoryView;
const jobs = () =>
  new CompanionJobs({
    sql: ctx.services.sql,
    keys: ctx.services.personKeys,
    gateway: ctx.services.ai,
    log: ctx.app.log,
  });

async function fixture() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const colleague = await addUser(ctx.app, owner, "student");
  return { owner, learner, colleague, tenantId: owner.user.tenantId };
}

describe("the companion's memory (ADR 0139)", () => {
  it("notes what the learner wants after the answer, sealed and for the learner alone", async () => {
    const f = await fixture();
    const first = await say(f.learner, "I want to build my own website with React. Where do I start?");
    expect(first.done).toBeDefined();
    expect(first.noted).toEqual([
      expect.objectContaining({
        kind: "goal",
        source: "conversation",
        conversationId: first.id,
        text: expect.stringContaining("build my own website with React"),
      }),
    ]);
    expect((await memory(f.learner)).memories.map((m) => m.text)).toEqual([first.noted[0]!.text]);

    // Sealed under the learner's own key, in rows only they see.
    const [raw] = await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx<{ text: string }[]>`select text from companion_memories`,
    );
    expect(raw!.text).toMatch(/^penc:v1:/);
    for (const other of [f.owner, f.colleague]) {
      expect((await memory(other)).memories).toEqual([]);
      expect(
        (await call(other, "PATCH", `/v1/companion/memory/${first.noted[0]!.id}`, { text: "Changed by someone else" }))
          .statusCode,
      ).toBe(404);
      expect((await call(other, "DELETE", `/v1/companion/memory/${first.noted[0]!.id}`)).statusCode).toBe(404);
    }
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: f.tenantId, userId: f.owner.user.id },
        (tx) => tx`select id from companion_memories`,
      ),
    ).toHaveLength(0);

    // The learner's own export has it; an administrator's doesn't.
    expect((await call(f.learner, "GET", "/v1/me/export")).json().mentor.memory.notes[0].text).toContain("React");
    const byAdmin = (await call(f.owner, "GET", `/v1/admin/users/${f.learner.user.id}/export`)).json();
    expect(JSON.stringify(byAdmin)).not.toContain("React");
  });

  it("lets the learner correct, add, remove and pause, and forget everything", async () => {
    const f = await fixture();
    const { noted } = await say(f.learner, "I want to learn Python for data analysis.");
    const id = noted[0]!.id;
    const edited = (
      await call(f.learner, "PATCH", `/v1/companion/memory/${id}`, {
        text: "Wants to learn Python with pandas.",
        kind: "tech",
      })
    ).json().memory as CompanionMemory;
    expect(edited).toMatchObject({ id, kind: "tech", text: "Wants to learn Python with pandas." });
    const added = await call(f.learner, "POST", "/v1/companion/memory", {
      kind: "constraint",
      text: "Three hours a week, evenings.",
    });
    expect(added.statusCode).toBe(201);
    expect(added.json().memory).toMatchObject({ source: "manual", kind: "constraint" });
    expect((await call(f.learner, "POST", "/v1/companion/memory", { text: "x" })).statusCode).toBe(400);

    // Paused: nothing new is noted.
    expect((await call(f.learner, "PUT", "/v1/companion/settings", { paused: true })).json()).toMatchObject({
      paused: true,
    });
    expect((await say(f.learner, "I want to learn Rust as well.")).noted).toEqual([]);
    expect((await memory(f.learner)).memories).toHaveLength(2);
    await call(f.learner, "PUT", "/v1/companion/settings", { paused: false });

    expect((await call(f.learner, "DELETE", `/v1/companion/memory/${id}`)).statusCode).toBe(200);
    expect((await memory(f.learner)).memories.map((m) => m.kind)).toEqual(["constraint"]);

    expect((await call(f.learner, "POST", "/v1/companion/forget", { confirm: "yes" })).statusCode).toBe(400);
    const gone = (
      await call(f.learner, "POST", "/v1/companion/forget", { confirm: "forget", conversations: true })
    ).json();
    expect(gone).toMatchObject({ memories: 1, conversations: 2 });
    expect((await memory(f.learner)).memories).toEqual([]);
    expect((await call(f.learner, "GET", "/v1/mentor/conversations")).json().conversations).toEqual([]);
  });

  it("summarises a conversation once it rests and keeps it for the next one", async () => {
    const f = await fixture();
    const { id } = await say(f.learner, "How do CSS grids work?");
    const [job] = await ctx.services.sql<
      { dueAt: Date }[]
    >`select due_at from companion_jobs where conversation_id = ${id} and kind = 'summary'`;
    expect(job!.dueAt.getTime()).toBeGreaterThan(Date.now() + 25 * 60_000);
    await ctx.services
      .sql`update companion_jobs set due_at = now() - interval '1 minute' where conversation_id = ${id}`;
    await jobs().tick();
    const view = await memory(f.learner);
    expect(view.summaries).toEqual([
      expect.objectContaining({
        conversationId: id,
        title: "How do CSS grids work?",
        text: expect.stringContaining("CSS grids"),
      }),
    ]);
    expect(await ctx.services.sql`select 1 from companion_jobs where conversation_id = ${id}`).toHaveLength(0);

    // Deleting the conversation takes its summary with it.
    expect((await call(f.colleague, "DELETE", `/v1/mentor/conversations/${id}`)).statusCode).toBe(404);
    expect((await call(f.learner, "DELETE", `/v1/mentor/conversations/${id}`)).statusCode).toBe(200);
    expect((await memory(f.learner)).summaries).toEqual([]);
  });

  it("applies the learner's own retention, not the organisation's", async () => {
    const f = await fixture();
    const asLearner = { tenantId: f.tenantId, userId: f.learner.user.id };
    const [old] = await withTenant(
      ctx.services.sql,
      asLearner,
      (tx) => tx<{ id: string }[]>`
      insert into mentor_conversations (tenant_id, user_id, created_at) values (${f.tenantId}, ${f.learner.user.id}, now() - interval '1 year') returning id
    `,
    );
    const { id: recent } = await say(f.learner, "What is a REST API?");
    expect((await call(f.learner, "PUT", "/v1/companion/settings", { retentionDays: 30 })).json()).toMatchObject({
      retentionDays: 30,
    });
    await jobs().tick();
    const left = await withTenant(
      ctx.services.sql,
      asLearner,
      (tx) => tx<{ id: string }[]>`select id from mentor_conversations`,
    );
    expect(left.map((c) => c.id)).toEqual([recent]);
    expect(old).toBeDefined();
    // Checked again tomorrow.
    const [next] = await ctx.services.sql<
      { dueAt: Date }[]
    >`select due_at from companion_jobs where user_id = ${f.learner.user.id} and kind = 'retention'`;
    expect(next!.dueAt.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    await call(f.learner, "PUT", "/v1/companion/settings", { retentionDays: null });
    expect(
      await ctx.services.sql`select 1 from companion_jobs where user_id = ${f.learner.user.id} and kind = 'retention'`,
    ).toHaveLength(0);
  });

  it("goes with the person's erasure", async () => {
    const f = await fixture();
    await say(f.learner, "I want to become a data engineer.");
    await call(f.learner, "PUT", "/v1/companion/settings", { retentionDays: 90 });
    expect((await call(f.owner, "DELETE", `/v1/admin/users/${f.learner.user.id}`)).statusCode).toBe(200);
    const asLearner = { tenantId: f.tenantId, userId: f.learner.user.id };
    expect(await withTenant(ctx.services.sql, asLearner, (tx) => tx`select 1 from companion_memories`)).toHaveLength(0);
    expect(await withTenant(ctx.services.sql, asLearner, (tx) => tx`select 1 from companion_settings`)).toHaveLength(0);
    expect(await ctx.services.sql`select 1 from companion_jobs where user_id = ${f.learner.user.id}`).toHaveLength(0);
  });
});
