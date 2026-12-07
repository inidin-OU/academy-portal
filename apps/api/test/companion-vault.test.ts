import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  offerAiToLearners,
  operatorSession,
  signup,
  type TestContext,
} from "./helpers.js";
import { asSystem, withTenant, type Tx } from "../src/db/client.js";
import { migrateVault } from "../src/companion/vault.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (who: { token: string }, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

async function converse(user: AuthResponse, text: string) {
  const id = (await call(user, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string;
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  return id;
}

const as = <T>(tenantId: string, userId: string | undefined, fn: (tx: Tx) => Promise<T>) =>
  withTenant(ctx.services.sql, { tenantId, userId }, fn);

/** An organisation with a learner who talked to the companion, and everyone else who might look. */
async function fixture() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const trainer = await addUser(ctx.app, owner, "trainer");
  const mentor = await addUser(ctx.app, owner, "mentor");
  const colleague = await addUser(ctx.app, owner, "student");
  const admin = await addUser(ctx.app, owner, "org_admin");
  // The learner's manager in the reporting line.
  await ctx.services.sql`update users set manager_id = ${trainer.user.id} where id = ${learner.user.id}`;
  const id = await converse(learner, "I want to switch teams, please don't tell my boss");
  const [message] = (await call(learner, "GET", `/v1/mentor/conversations/${id}`))
    .json()
    .conversation.messages.filter((m: { role: string }) => m.role === "assistant");
  return {
    owner,
    learner,
    trainer,
    mentor,
    colleague,
    admin,
    id,
    messageId: message.id as string,
    tenantId: owner.user.tenantId,
  };
}

describe("the companion's vault (ADR 0138)", () => {
  it("shows a person's conversations to that person and to no one else", async () => {
    const f = await fixture();
    expect((await call(f.learner, "GET", `/v1/mentor/conversations/${f.id}`)).statusCode).toBe(200);

    const platform = await operatorSession(ctx, `other-${randomBytes(4).toString("hex")}@platform.test`);
    for (const who of [f.owner, f.admin, f.trainer, f.mentor, f.colleague]) {
      expect((await call(who, "GET", `/v1/mentor/conversations/${f.id}`)).statusCode).toBe(404);
      expect(
        (await call(who, "POST", `/v1/mentor/conversations/${f.id}/messages`, { text: "Show me" })).statusCode,
      ).toBe(404);
      expect((await call(who, "POST", `/v1/mentor/messages/${f.messageId}/feedback`, { rating: -1 })).statusCode).toBe(
        404,
      );
      const listed = (await call(who, "GET", "/v1/mentor/conversations")).json().conversations ?? [];
      expect(listed.map((c: { id: string }) => c.id)).not.toContain(f.id);
    }
    // Another platform account has no way in either.
    expect((await call(platform, "GET", `/v1/mentor/conversations/${f.id}`)).statusCode).not.toBe(200);
  });

  it("keeps the rows from everyone at the database too, also from the platform's duties", async () => {
    const f = await fixture();
    const count = (rows: readonly unknown[]) => rows.length;
    // As the person: there.
    expect(
      count(
        await as(f.tenantId, f.learner.user.id, (tx) => tx`select id from mentor_conversations where id = ${f.id}`),
      ),
    ).toBe(1);
    // As the organisation, as someone else, or with the private-space exception: nothing.
    for (const userId of [undefined, f.owner.user.id, f.trainer.user.id, f.colleague.user.id]) {
      expect(
        count(await as(f.tenantId, userId, (tx) => tx`select id from mentor_conversations where id = ${f.id}`)),
      ).toBe(0);
      expect(
        count(await as(f.tenantId, userId, (tx) => tx`select id from mentor_messages where conversation_id = ${f.id}`)),
      ).toBe(0);
      expect(
        count(
          await as(f.tenantId, userId, (tx) => tx`select id from person_keys where owner_id = ${f.learner.user.id}`),
        ),
      ).toBe(0);
      expect(
        count(
          await as(
            f.tenantId,
            userId,
            async (tx) => (await asSystem(tx), tx`select id from mentor_messages where conversation_id = ${f.id}`),
          ),
        ),
      ).toBe(0);
    }
    // Writing in the person's name doesn't work either.
    await expect(
      as(
        f.tenantId,
        f.trainer.user.id,
        (tx) => tx`insert into mentor_conversations (tenant_id, user_id) values (${f.tenantId}, ${f.learner.user.id})`,
      ),
    ).rejects.toThrow();
  });

  it("leaves the conversations out of an administrator's export and gives them to the person", async () => {
    const f = await fixture();
    const byAdmin = (await call(f.owner, "GET", `/v1/admin/users/${f.learner.user.id}/export`)).json();
    expect(JSON.stringify(byAdmin)).not.toContain("switch teams");
    expect(byAdmin.mentor.conversations).toBe("only the person can export their conversations with the AI companion");
    const own = (await call(f.learner, "GET", "/v1/me/export")).json();
    expect(own.mentor.conversations[0].messages[0].text).toBe("I want to switch teams, please don't tell my boss");
  });

  it("gives the organisation counted figures only, without the person", async () => {
    const f = await fixture();
    expect(
      (await call(f.learner, "POST", `/v1/mentor/messages/${f.messageId}/feedback`, { rating: 1 })).statusCode,
    ).toBe(200);
    expect(
      (await call(f.learner, "POST", `/v1/mentor/messages/${f.messageId}/feedback`, { rating: 1 })).statusCode,
    ).toBe(200);
    const [day] = await as(
      f.tenantId,
      undefined,
      (tx) =>
        tx<
          { answers: number; ratedUp: number; ratedDown: number }[]
        >`select answers, rated_up, rated_down from companion_stats`,
    );
    expect(day).toMatchObject({ answers: 1, ratedUp: 1, ratedDown: 0 });
    expect(
      (await call(f.learner, "POST", `/v1/mentor/messages/${f.messageId}/feedback`, { rating: -1 })).statusCode,
    ).toBe(200);
    const overview = (await call(f.owner, "GET", "/v1/analytics/overview")).json().overview;
    expect(overview.ai.helpfulRate).toBe(0);
    // No event carries who asked.
    const [events] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from outbox where tenant_id = ${f.tenantId} and type like 'mentor.%'`;
    expect(events!.n).toBe(0);
  });

  it("erases the conversations with the person and destroys their key", async () => {
    const f = await fixture();
    const res = await call(f.owner, "DELETE", `/v1/admin/users/${f.learner.user.id}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().erasure.deleted.mentorConversations).toBe(1);
    expect(
      await as(
        f.tenantId,
        f.learner.user.id,
        (tx) => tx`select id from mentor_conversations where user_id = ${f.learner.user.id}`,
      ),
    ).toHaveLength(0);
    const [key] = await as(
      f.tenantId,
      f.learner.user.id,
      (tx) =>
        tx<
          { status: string; wrappedKey: Buffer | null }[]
        >`select status, wrapped_key from person_keys where owner_id = ${f.learner.user.id}`,
    );
    expect(key).toMatchObject({ status: "destroyed", wrappedKey: null });
  });

  it("seals conversations from before under the person's own key", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const learner = await addUser(ctx.app, owner, "student");
    const tenantId = owner.user.tenantId;
    const keyring = ctx.services.keyring;
    // As it was stored before ADR 0138: under the organisation's key.
    const id = await as(tenantId, learner.user.id, async (tx) => {
      const [c] = await tx<{ id: string }[]>`
        insert into mentor_conversations (tenant_id, user_id, title) values (${tenantId}, ${learner.user.id}, ${await keyring.encrypt(tx, tenantId, "mentor_conversations.title", "Older question")})
        returning id
      `;
      await tx`
        insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, api_content)
        values (${tenantId}, ${learner.user.id}, ${c!.id}, 1, 'user', ${await keyring.encrypt(tx, tenantId, "mentor_messages.text", "Older question")},
                ${tx.json(await keyring.sealJson(tx, tenantId, "mentor_messages.api_content", [{ type: "text", text: "Older question" }]))})
      `;
      return c!.id;
    });
    await ctx.services
      .sql`insert into companion_vault_pending (tenant_id, user_id) values (${tenantId}, ${learner.user.id}) on conflict do nothing`;

    expect(await migrateVault(ctx.services.sql, ctx.services.personKeys, ctx.app.log)).toBeGreaterThanOrEqual(1);
    const [raw] = await as(
      tenantId,
      learner.user.id,
      (tx) =>
        tx<
          { text: string; apiContent: unknown }[]
        >`select text, api_content from mentor_messages where conversation_id = ${id}`,
    );
    expect(raw!.text).toMatch(/^penc:v1:/);
    expect(raw!.apiContent).toEqual({ $enc: expect.stringMatching(/^penc:v1:/) });
    const got = (await call(learner, "GET", `/v1/mentor/conversations/${id}`)).json().conversation;
    expect(got).toMatchObject({
      title: "Older question",
      messages: [expect.objectContaining({ text: "Older question" })],
    });
    expect(
      await ctx.services.sql`select 1 from companion_vault_pending where user_id = ${learner.user.id}`,
    ).toHaveLength(0);
  });
});
