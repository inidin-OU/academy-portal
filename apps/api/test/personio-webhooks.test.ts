import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { loadConfig } from "../src/config.js";
import { F_HR_CREDENTIALS, dueHrWebhookConnections, runHrSync, type HrDeps } from "../src/hr/sync.js";
import { F_HR_HOOK_SECRETS, verifyPersonioSignature, type HrHookSecrets } from "../src/hr/hooks.js";
import type { HrPerson } from "../src/hr/source.js";
import { Keyring } from "../src/crypto/keyring.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const secret = "abc123".repeat(10);
const stamp = (date = new Date()) => date.toISOString().replace(/\.\d{3}Z$/, "Z");
const sign = (raw: string, timestamp: string, key = secret) =>
  createHmac("sha256", key)
    .update(timestamp + "." + raw)
    .digest("hex");
function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function fixture() {
  const org = await signup(ctx.app);
  const user = await addUser(ctx.app, org, "student");
  const tenantId = org.user.tenantId;
  const id = await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    const creds = JSON.stringify(
      await ctx.services.keyring.sealJson(tx, tenantId, F_HR_CREDENTIALS, {
        clientId: "id",
        clientSecret: "api-secret",
      }),
    );
    const secrets = await ctx.services.keyring.sealJson(tx, tenantId, F_HR_HOOK_SECRETS, {
      current: secret,
      previous: null,
    });
    const [c] = await tx<{ id: string }[]>`insert into hr_connections
      (tenant_id, kind, credentials, credentials_hint, confirmed_at, hook_company_id, hook_secrets)
      values (${tenantId}, 'personio', ${creds}, 'test', now(), '123', ${tx.json(secrets)}) returning id`;
    return c!.id;
  });
  const people: HrPerson[] = [
    {
      externalId: "p1",
      email: user.user.email,
      name: "Learner",
      active: true,
      endDate: null,
      fields: { department: "Research" },
    },
  ];
  const deps: HrDeps = {
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    redis: ctx.services.redis,
    identities: ctx.services.identities,
    config: loadConfig(),
    source: () => ({ check: async () => "test", people: async () => structuredClone(people) }),
  };
  const raw = (event = "person.updated", company = "123") =>
    JSON.stringify({
      company_id: company,
      event_name: event,
      occurred_at: new Date().toISOString(),
      payload: { person: { id: "p1" }, nonce: randomUUID(), note: "Straße" },
    });
  const deliver = (payload: string, key = secret, timestamp = stamp(), url = `/v1/hr/hooks/${id}`) =>
    ctx.app.inject({
      method: "POST",
      url,
      payload,
      headers: {
        "content-type": "application/json",
        "x-personio-webhook-timestamp": timestamp,
        "x-personio-webhook-signature": sign(payload, timestamp, key),
      },
    });
  const row = async () => (await ctx.services.sql`select * from hr_connections where id = ${id}`)[0]!;
  const due = async () =>
    (await dueHrWebhookConnections(ctx.services.sql, new Date())).some((r) => r.tenantId === tenantId);
  const run = () => runHrSync(deps, tenantId, { mode: "apply", trigger: "webhook" });
  return { org, user, tenantId, id, people, deps, raw, deliver, row, due, run };
}

describe("signed Personio webhooks", () => {
  it("matches the provider vector and rejects modified bytes, old/future stamps and expired keys", () => {
    const current = "5e54aea2f2746789e0a569d6208f2cf40944b3ba262f344628816bd8ea20dc28";
    const raw = Buffer.from('{"event":"ping"}');
    const timestamp = "2026-06-24T15:00:00Z";
    const expected = "a8bf1302902ef5eb7e215be6609aa86462adeb7cbc378811801fea691e0f064d";
    const now = new Date(timestamp);
    expect(() => verifyPersonioSignature(raw, timestamp, expected, { current, previous: null }, now)).not.toThrow();
    expect(() =>
      verifyPersonioSignature(Buffer.from('{"event": "ping"}'), timestamp, expected, { current, previous: null }, now),
    ).toThrow();
    for (const shifted of [now.getTime() - 301_000, now.getTime() + 301_000])
      expect(() =>
        verifyPersonioSignature(raw, timestamp, expected, { current, previous: null }, new Date(shifted)),
      ).toThrow();
    const rotated: HrHookSecrets = { current: secret, previous: { value: current, expiresAt: "2026-06-25T00:00:00Z" } };
    expect(() => verifyPersonioSignature(raw, timestamp, "0".repeat(64) + "," + expected, rotated, now)).not.toThrow();
    rotated.previous!.expiresAt = timestamp;
    expect(() => verifyPersonioSignature(raw, timestamp, expected, rotated, now)).toThrow();
    expect(() => verifyPersonioSignature(raw, undefined, expected, rotated, now)).toThrow();
  });

  it("authenticates raw HTTP bytes, scopes the company and persists only a digest", async () => {
    const f = await fixture();
    const payload = f.raw();
    expect((await f.deliver(payload, "wrong-key")).statusCode).toBe(401);
    expect((await f.deliver(f.raw("person.updated", "another-company"))).statusCode).toBe(401);
    expect((await f.deliver(payload, secret, stamp(new Date(Date.now() - 301_000)))).statusCode).toBe(401);
    expect((await f.deliver(payload, secret, stamp(), `/v1/hr/hooks/${randomUUID()}`)).statusCode).toBe(401);
    expect((await f.deliver("{")).statusCode).toBe(400);
    expect((await f.deliver("x".repeat(65537))).statusCode).toBe(413);
    expect((await f.row()).hookRequestedSeq).toBe("0");
    expect((await f.deliver(payload)).statusCode).toBe(202);
    expect((await f.deliver(payload)).statusCode).toBe(202);
    expect((await f.row()).hookRequestedSeq).toBe("1");
    const receipts = await ctx.services.sql`select * from hr_hook_receipts where connection_id = ${f.id}`;
    expect(receipts).toHaveLength(1);
    expect(receipts[0]!.eventHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(receipts)).not.toContain("Straße");
    expect((await f.deliver(f.raw("document.created"))).statusCode).toBe(202);
    expect((await f.row()).hookRequestedSeq).toBe("1");
    await f.run();
    await f.deliver(payload);
    expect(await f.due()).toBe(false); // A later retry does not trigger another missing-person count.
  });

  it("keeps events arriving during a fetch for another run and coalesces duplicate workers", async () => {
    const f = await fixture();
    await f.deliver(f.raw());
    const entered = barrier(),
      release = barrier();
    f.deps.source = () => ({
      check: async () => "test",
      people: async () => {
        const snapshot = structuredClone(f.people);
        entered.resolve();
        await release.promise;
        return snapshot;
      },
    });
    const first = f.run();
    await entered.promise;
    await expect(f.run()).rejects.toMatchObject({ code: "hr_run_running" });
    f.people[0]!.fields.department = "Changed during fetch";
    await f.deliver(f.raw("employment.updated"));
    release.resolve();
    expect((await first).status).toBe("succeeded");
    expect(await f.row()).toMatchObject({ hookRequestedSeq: "2", hookProcessedSeq: "1" });
    // A fresh worker reads durable state; no in-memory task from the HTTP request is needed.
    f.deps.source = () => ({ check: async () => "test", people: async () => structuredClone(f.people) });
    expect(await f.due()).toBe(true);
    expect((await f.run()).status).toBe("succeeded");
    expect(await f.due()).toBe(false);
    const [user] = await ctx.services.sql`select department from users where id = ${f.user.user.id}`;
    expect(user!.department).toBe("Changed during fetch");
  });

  it("retains failed work with backoff and recovers an expired run lease", async () => {
    const f = await fixture();
    await f.deliver(f.raw());
    f.deps.source = () => ({
      check: async () => "test",
      people: async () => {
        throw new Error("provider temporarily offline");
      },
    });
    expect((await f.run()).status).toBe("failed");
    expect(await f.row()).toMatchObject({ hookRequestedSeq: "1", hookProcessedSeq: "0" });
    expect(await f.due()).toBe(false);
    await ctx.services.sql`update hr_connections set hook_retry_at = now() - interval '1 minute' where id = ${f.id}`;
    await ctx.services.sql`insert into hr_runs (tenant_id, connection_id, mode, trigger, lease_expires_at)
      values (${f.tenantId}, ${f.id}, 'apply', 'webhook', now() - interval '1 minute')`;
    f.deps.source = () => ({ check: async () => "test", people: async () => structuredClone(f.people) });
    expect(await f.due()).toBe(true);
    expect((await f.run()).status).toBe("succeeded");
    expect(await f.due()).toBe(false);
    const expired = await ctx.services
      .sql`select id from hr_runs where connection_id = ${f.id} and error_code = 'hr_run_expired'`;
    expect(expired).toHaveLength(1);
  });

  it("retains paused requests, waits for confirmation and stops after removing signing", async () => {
    const f = await fixture();
    await ctx.services.sql`update hr_connections set enabled = false, confirmed_at = null where id = ${f.id}`;
    expect((await f.deliver(f.raw())).statusCode).toBe(202);
    expect(await f.due()).toBe(false);
    await ctx.services.sql`update hr_connections set enabled = true where id = ${f.id}`;
    expect(await f.due()).toBe(false);
    await ctx.services.sql`update hr_connections set confirmed_at = now() where id = ${f.id}`;
    expect(await f.due()).toBe(true);
    await f.run();
    await f.deliver(f.raw());
    const removed = await ctx.app.inject({ method: "DELETE", url: "/v1/admin/hr/hook", headers: bearer(f.org.token) });
    expect(removed.statusCode).toBe(200);
    expect(await f.due()).toBe(false);
    expect((await f.deliver(f.raw())).statusCode).toBe(401);
  });

  it("rotates signing and organisation keys without revealing secrets or breaking credentials", async () => {
    const f = await fixture();
    const next = "d".repeat(64);
    const configure = await ctx.app.inject({
      method: "POST",
      url: "/v1/admin/hr/hook",
      headers: bearer(f.org.token),
      payload: { companyId: "123", signingSecret: next },
    });
    expect(configure.statusCode).toBe(200);
    expect(configure.body).not.toContain(next);
    expect(configure.body).not.toContain(secret);
    expect((await f.deliver(f.raw())).statusCode).toBe(202);
    expect((await f.deliver(f.raw(), next)).statusCode).toBe(202);
    const before = await f.row();
    expect(JSON.stringify(before.hookSecrets)).not.toContain(next);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/admin/keys/rotate", headers: bearer(f.org.token) })).statusCode,
    ).toBe(201);
    const re = await ctx.app.inject({ method: "POST", url: "/v1/admin/keys/reencrypt", headers: bearer(f.org.token) });
    expect(re.statusCode).toBe(200);
    expect(re.json().rewritten).toMatchObject({ "hr_connections.credentials": 1, "hr_connections.hook_secrets": 1 });
    const after = await f.row();
    expect(Keyring.keyIdOf(after.hookSecrets)).not.toBe(Keyring.keyIdOf(before.hookSecrets));
    const creds = await withTenant(ctx.services.sql, { tenantId: f.tenantId }, (tx) =>
      ctx.services.keyring.openJson(tx, f.tenantId, F_HR_CREDENTIALS, JSON.parse(after.credentials)),
    );
    expect(creds).toEqual({ clientId: "id", clientSecret: "api-secret" });
    expect((await f.deliver(f.raw(), next)).statusCode).toBe(202);
    await f.run();
    // Expired retiring secrets no longer authenticate deliveries.
    await withTenant(ctx.services.sql, { tenantId: f.tenantId }, async (tx) => {
      const bundle = await ctx.services.keyring.sealJson(tx, f.tenantId, F_HR_HOOK_SECRETS, {
        current: next,
        previous: { value: secret, expiresAt: new Date(Date.now() - 1).toISOString() },
      });
      await tx`update hr_connections set hook_secrets = ${tx.json(bundle)} where id = ${f.id}`;
    });
    expect((await f.deliver(f.raw())).statusCode).toBe(401);
    const admin = await addUser(ctx.app, f.org, "org_admin");
    await ctx.services.sql`update users set roles = '{student}' where id = ${admin.user.id}`;
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/admin/hr/hook",
          headers: bearer(admin.token),
          payload: { companyId: "123", signingSecret: next },
        })
      ).statusCode,
    ).toBe(403);
  });
});
