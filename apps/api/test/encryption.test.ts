import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { open, seal } from "../src/crypto/kms.js";
import { OrganisationFileKeys } from "../src/crypto/file-keys.js";
import { hashPassword } from "../src/auth/passwords.js";
import { withTenant, type Tx } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

async function converse(user: AuthResponse, text: string, conversationId?: string) {
  const id = conversationId ?? (await call(user, "POST", "/v1/mentor/conversations", {})).json().conversation.id;
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  return id as string;
}

/** A message in the organisation's inbox: sealed under the organisation's key. */
async function write(from: AuthResponse, to: AuthResponse, body: string) {
  const res = await call(from, "POST", "/v1/inbox", { recipientIds: [to.user.id], subject: "Keys", body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}
const firstBody = async (user: AuthResponse, id: string) =>
  (await call(user, "GET", `/v1/inbox/${id}`)).json().messages[0].body as string;

/** The companion's rows as the person (row-level security shows them to no one else). */
const asPerson = <T>(user: AuthResponse, fn: (tx: Tx) => Promise<T>) =>
  withTenant(ctx.services.sql, { tenantId: user.user.tenantId, userId: user.user.id }, fn);

/**
 * A tenant-run key service (BYOK): wraps and unwraps with a key the platform
 * never sees, and can cut the platform off at any time.
 */
async function tenantKeyService(token: string) {
  const key = randomBytes(32);
  const state = { revoked: false, calls: 0 };
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      state.calls++;
      if (req.headers.authorization !== `Bearer ${token}` || state.revoked) {
        res.writeHead(403).end();
        return;
      }
      const { plaintext, ciphertext, context } = JSON.parse(body);
      const aad = `byok:${context.tenantId}`;
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url === "/wrap")
        res.end(JSON.stringify({ ciphertext: seal(key, Buffer.from(plaintext, "base64"), aad).toString("base64") }));
      else res.end(JSON.stringify({ plaintext: open(key, Buffer.from(ciphertext, "base64"), aad).toString("base64") }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    state,
    close: () => new Promise((r) => server.close(r)),
  };
}

describe("encryption at rest", () => {
  it("seals the companion's conversations under the person's own key, bound to the person and field (ADR 0138)", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const colleague = await addUser(ctx.app, owner, "student");
    await offerAiToLearners(ctx.app, owner);
    const id = await converse(learner, "My manager says I am slow at Kubernetes");
    await converse(learner, "How do I get faster?", id);

    const raw = await asPerson(
      learner,
      (tx) =>
        tx<
          { text: string; apiContent: unknown }[]
        >`select text, api_content from mentor_messages where conversation_id = ${id} order by seq`,
    );
    expect(raw).toHaveLength(4);
    for (const r of raw) {
      expect(r.text).toMatch(/^penc:v1:/);
      expect(r.apiContent).toEqual({ $enc: expect.stringMatching(/^penc:v1:/) });
    }
    const [conv] = await asPerson(
      learner,
      (tx) => tx<{ title: string }[]>`select title from mentor_conversations where id = ${id}`,
    );
    expect(conv!.title).toMatch(/^penc:v1:/);
    // The person's key is wrapped by the platform's key service, never stored in the clear.
    const [key] = await asPerson(
      learner,
      (tx) => tx<{ wrappedKey: Buffer }[]>`select wrapped_key from person_keys where owner_id = ${learner.user.id}`,
    );
    expect(key!.wrappedKey.length).toBeGreaterThan(32);

    const got = (await call(learner, "GET", `/v1/mentor/conversations/${id}`)).json().conversation;
    expect(got.title).toBe("My manager says I am slow at Kubernetes");
    expect(got.messages.map((m: { text: string }) => m.text)[2]).toBe("How do I get faster?");
    expect((await call(learner, "GET", "/v1/mentor/conversations")).json().conversations[0].title).toBe(
      "My manager says I am slow at Kubernetes",
    );
    expect((await call(learner, "GET", "/v1/me/export")).json().mentor.conversations[0].messages[0].text).toBe(
      "My manager says I am slow at Kubernetes",
    );

    // Moved to another field, it does not open; another person finds no key at all.
    await expect(
      asPerson(learner, (tx) =>
        ctx.services.personKeys.decrypt(
          tx,
          { tenantId: owner.user.tenantId, userId: learner.user.id, field: "mentor_conversations.title" },
          raw[0]!.text,
        ),
      ),
    ).rejects.toThrow();
    await expect(
      asPerson(colleague, (tx) =>
        ctx.services.personKeys.decrypt(
          tx,
          { tenantId: owner.user.tenantId, userId: colleague.user.id, field: "mentor_messages.text" },
          raw[0]!.text,
        ),
      ),
    ).rejects.toThrow();
    await expect(
      asPerson(colleague, (tx) =>
        ctx.services.personKeys.decrypt(
          tx,
          { tenantId: owner.user.tenantId, userId: learner.user.id, field: "mentor_messages.text" },
          raw[0]!.text,
        ),
      ),
    ).rejects.toThrow();
    // The organisation's key doesn't open it either.
    await expect(
      withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
        ctx.services.keyring.decrypt(
          tx,
          owner.user.tenantId,
          "mentor_messages.text",
          raw[0]!.text.replace(/^penc:/, "enc:"),
        ),
      ),
    ).rejects.toThrow();
    // Each key unwrapped from the key service is noted, with why, for the person alone.
    ctx.services.personKeys.invalidate();
    await call(learner, "GET", `/v1/mentor/conversations/${id}`);
    const audit = await asPerson(
      learner,
      (tx) => tx<{ purpose: string }[]>`select purpose from person_key_audit where owner_id = ${learner.user.id}`,
    );
    expect(audit.map((a) => a.purpose)).toContain("read");
  });

  it("rotates the organisation's keys and re-encrypts its data, leaving the companion's alone", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    await offerAiToLearners(ctx.app, owner);
    const thread = await write(ana, ben, "First secret");
    const id = await converse(ana, "Only mine");
    const [v1] = (await call(owner, "GET", "/v1/admin/keys")).json().keys;
    expect(v1).toMatchObject({ version: 1, provider: "platform", status: "active" });

    expect((await call(owner, "POST", "/v1/admin/keys/rotate")).statusCode).toBe(201);
    await write(ana, ben, "Second secret");
    const keys = (await call(owner, "GET", "/v1/admin/keys")).json().keys;
    expect(keys.map((k: { version: number; status: string }) => [k.version, k.status])).toEqual([
      [2, "active"],
      [1, "retired"],
    ]);
    // Old data stays readable with the retired key.
    expect(await firstBody(ben, thread)).toBe("First secret");

    const re = (await call(owner, "POST", "/v1/admin/keys/reencrypt")).json().rewritten;
    expect(re).toMatchObject({ "messages.body": 1, "conversations.subject": 1 });
    expect(Object.keys(re).some((k) => k.startsWith("mentor_"))).toBe(false);
    const keyIds = await ctx.services.sql<
      { k: string }[]
    >`select split_part(body, ':', 3) as k from messages where conversation_id = ${thread}`;
    expect(new Set(keyIds.map((r) => r.k))).toEqual(new Set([keys[0].id]));
    expect((await call(ana, "GET", `/v1/mentor/conversations/${id}`)).json().conversation.messages[0].text).toBe(
      "Only mine",
    );
    const actions = (await call(owner, "GET", "/v1/admin/audit"))
      .json()
      .entries.map((e: { action: string }) => e.action);
    expect(actions.slice(0, 2)).toEqual(["key.reencrypted", "key.rotated"]);
  });

  it("uses the tenant's own key service (BYOK), loses access when the tenant revokes it, and never holds the companion's key", async () => {
    const owner = await signup(ctx.app);
    // Only administrators hold the keys.
    const admin = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    await offerAiToLearners(ctx.app, owner);
    const kms = await tenantKeyService("tenant-held-secret-token");
    try {
      expect(
        (await call(admin, "PUT", "/v1/admin/keys/external", { url: kms.url, token: "tenant-held-secret-token" }))
          .statusCode,
      ).toBe(403);
      const bad = await call(owner, "PUT", "/v1/admin/keys/external", {
        url: kms.url,
        token: "wrong-token-wrong-token",
      });
      expect(bad.statusCode).toBe(503);
      const ok = await call(owner, "PUT", "/v1/admin/keys/external", {
        url: kms.url,
        token: "tenant-held-secret-token",
      });
      expect(ok.statusCode, ok.body).toBe(201);
      expect(ok.json().key).toMatchObject({ provider: "external", status: "active" });
      // The access token is stored sealed, never in the clear.
      const [row] = await ctx.services.sql<
        { externalToken: Buffer }[]
      >`select external_token from tenant_keys where tenant_id = ${owner.user.tenantId} and status = 'active'`;
      expect(row!.externalToken.toString()).not.toContain("tenant-held-secret-token");

      const thread = await write(ana, ben, "Protected by our own key");
      const id = await converse(ana, "Mine, not the organisation's");
      ctx.services.keyring.invalidate();
      ctx.services.personKeys.invalidate();
      expect(await firstBody(ben, thread)).toBe("Protected by our own key");
      expect(kms.state.calls).toBeGreaterThan(0);

      // The tenant pulls the plug: the platform can no longer read their data.
      kms.state.revoked = true;
      ctx.services.keyring.invalidate();
      ctx.services.personKeys.invalidate();
      expect(await firstBody(ben, thread)).toBe("[encrypted; key unavailable]");
      // The companion's conversation was never under the organisation's key: still the person's.
      expect((await call(ana, "GET", `/v1/mentor/conversations/${id}`)).json().conversation.messages[0].text).toBe(
        "Mine, not the organisation's",
      );

      kms.state.revoked = false;
      ctx.services.keyring.invalidate();
      expect(await firstBody(ben, thread)).toBe("Protected by our own key");
    } finally {
      await kms.close();
    }
  });

  it.each(["current", "byId"] as const)("renews KMS authorisation for %s at the original deadline", async (lookup) => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const token = randomBytes(24).toString("hex");
    const kms = await tenantKeyService(token);
    let instant = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => instant);
    try {
      const rotated = await call(owner, "PUT", "/v1/admin/keys/external", { url: kms.url, token });
      expect(rotated.statusCode).toBe(201);
      const keyId: string = rotated.json().key.id;
      const { sql, keyring } = ctx.services;
      keyring.invalidate();
      await withTenant(sql, { tenantId }, (tx) => keyring.fileKeyById(tx, tenantId, keyId));
      const before = kms.state.calls;
      const orgs = new OrganisationFileKeys({ sql, keyring });
      const read = () => (lookup === "current" ? orgs.current(tenantId) : orgs.byId(tenantId, keyId));
      instant += 29_000;
      const first = await read();
      expect(first).toBeTruthy();
      expect(kms.state.calls).toBe(before);
      instant += 1_000;
      expect(await read()).toEqual(first);
      expect(kms.state.calls).toBe(before + 1);
    } finally {
      clock.mockRestore();
      await kms.close();
    }
  });

  it("crypto-shreds a tenant's data on request", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const thread = await write(ana, ben, "Delete me for good");
    expect((await call(admin, "DELETE", "/v1/admin/keys", { confirm: "destroy all data keys" })).statusCode).toBe(403);
    expect((await call(owner, "DELETE", "/v1/admin/keys", { confirm: "yes" })).statusCode).toBe(400);
    // The open session alone isn't enough: with a password, it's asked for.
    const password = "Shred it all 4 good!";
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword(password)} where id = (select account_id from users where id = ${owner.user.id})`;
    expect((await call(owner, "DELETE", "/v1/admin/keys", { confirm: "destroy all data keys" })).json().error).toBe(
      "wrong_password",
    );
    expect(
      (await call(owner, "DELETE", "/v1/admin/keys", { confirm: "destroy all data keys", password: "not it" })).json()
        .error,
    ).toBe("wrong_password");
    expect(await firstBody(ben, thread)).toBe("Delete me for good");
    expect(
      (await call(owner, "DELETE", "/v1/admin/keys", { confirm: "destroy all data keys", password })).json(),
    ).toEqual({ destroyed: 1 });

    expect(await firstBody(ben, thread)).toBe("[encrypted; key unavailable]");
    const [k] = await ctx.services.sql<
      { wrappedKey: Buffer | null; status: string }[]
    >`select wrapped_key, status from tenant_keys where tenant_id = ${owner.user.tenantId}`;
    expect(k).toMatchObject({ wrappedKey: null, status: "destroyed" });
    // New data gets a fresh key.
    await write(ana, ben, "A fresh start");
    expect((await call(owner, "GET", "/v1/admin/keys")).json().keys.map((x: { status: string }) => x.status)).toEqual([
      "active",
      "destroyed",
    ]);
  });
});
