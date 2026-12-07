import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { contractEnded } from "../src/modules/organisation/contract-end.js";
import { withTenant } from "../src/db/client.js";
import { resolveGitToken } from "../src/modules/mcp/tokens.js";

/** Machines and agents stop when an organisation's contract ends (ADR 0434). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (token: string, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function machine(owner: AuthResponse) {
  const created = await call(owner.token, "POST", "/v1/integrations/machine-clients", {
    name: "n8n",
    scopes: ["people:read"],
  });
  expect(created.statusCode, created.body).toBe(201);
  const c = created.json() as { client: { id: string }; secret: string };
  const issued = await ctx.app.inject({
    method: "POST",
    url: "/v1/integration-oauth/token",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
    },
    payload: "grant_type=client_credentials",
  });
  return issued.json().access_token as string;
}

async function personalToken(owner: AuthResponse) {
  const res = await call(owner.token, "POST", "/v1/me/tokens", { name: "Script" });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().secret as string;
}

const mcp = (secret: string) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });

describe("the end of an organisation's contract", () => {
  it("stops machine clients and personal or agent tokens; people still sign in", async () => {
    const owner = await signup(ctx.app);
    const tenant = owner.user.tenantId;
    const bot = await machine(owner);
    const token = await personalToken(owner);
    expect((await call(bot, "GET", "/v1/integration-api/people")).statusCode).toBe(200);
    expect((await mcp(token)).statusCode).toBe(200);

    // A termination that takes effect in 30 days changes nothing yet.
    await ctx.services
      .sql`insert into organisation_restrictions (tenant_id, kind, facts, rule, effective_at, imposed_by)
      values (${tenant}, 'termination', 'The organisation gave notice in writing.', 'Terms § 12(4)', now() + interval '30 days', 'ops@example.test')`;
    expect(await contractEnded(ctx.services.sql, tenant)).toBe(false);
    expect((await call(bot, "GET", "/v1/integration-api/people")).statusCode).toBe(200);

    // Once it takes effect, machines and agents are out.
    await ctx.services
      .sql`update organisation_restrictions set effective_at = now() - interval '1 minute' where tenant_id = ${tenant} and kind = 'termination'`;
    expect(await contractEnded(ctx.services.sql, tenant)).toBe(true);
    const refused = await call(bot, "GET", "/v1/integration-api/people");
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("contract_ended");
    expect((await mcp(token)).statusCode).toBe(401);
    // The person still has their session, for the export.
    expect((await call(owner.token, "GET", "/v1/me")).statusCode).toBe(200);

    // Lifted (taken back), everything works again.
    await ctx.services
      .sql`update organisation_restrictions set lifted_at = now() where tenant_id = ${tenant} and kind = 'termination'`;
    expect((await call(bot, "GET", "/v1/integration-api/people")).statusCode).toBe(200);
  });

  // The other machine ways in end too, and come back unchanged when the end is lifted.
  it("stops Git, SCIM, the HR webhook and outgoing webhooks, and lifting it deletes or revokes nothing", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenant = owner.user.tenantId;
    const received: string[] = [];
    const receiver = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        received.push(req.url ?? "");
        res.end("ok");
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    const path = `/hook-${randomUUID().slice(0, 8)}`;
    try {
      const bot = await machine(owner);
      const token = await personalToken(owner);
      const gitRes = await call(owner.token, "POST", "/v1/me/tokens", { name: "Git", scope: "git" });
      expect(gitRes.statusCode, gitRes.body).toBe(201);
      const git = gitRes.json().secret as string;
      const scimRes = await call(owner.token, "POST", "/v1/admin/scim/tokens", { name: "Directory" });
      expect(scimRes.statusCode, scimRes.body).toBe(201);
      const scim = scimRes.json().secret as string;
      const scimUsers = () =>
        ctx.app.inject({ method: "GET", url: "/scim/v2/Users", headers: { authorization: `Bearer ${scim}` } });
      const [hr] = await sql<
        { id: string }[]
      >`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, confirmed_at)
        values (${tenant}, 'personio', '{}', 'test', now()) returning id`;
      const hrHook = () =>
        ctx.app.inject({
          method: "POST",
          url: `/v1/hr/hooks/${hr!.id}`,
          headers: { "content-type": "application/json" },
          payload: "{}",
        });
      const hook = await call(owner.token, "POST", "/v1/admin/webhooks", {
        url: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}${path}`,
        events: ["person.updated"],
      });
      expect(hook.statusCode, hook.body).toBe(201);
      const subscription = hook.json().webhook.id as string;
      const event = (department: string) =>
        withTenant(
          sql,
          { tenantId: tenant },
          (tx) => tx`update users set department = ${department} where id = ${owner.user.id}`,
        );
      const deliver = async () => {
        for (let i = 0; i < 20 && (await ctx.services.webhooks.runOnce()) > 0; i++);
      };
      const hits = () => received.filter((r) => r === path).length;
      const counts = async () =>
        (
          await sql<{ tokens: number; scim: number; hr: number; hooks: number; clients: number }[]>`select
        (select count(*)::int from access_tokens where user_id = ${owner.user.id} and revoked_at is null) as tokens,
        (select count(*)::int from scim_tokens where tenant_id = ${tenant} and revoked_at is null) as scim,
        (select count(*)::int from hr_connections where tenant_id = ${tenant}) as hr,
        (select count(*)::int from webhook_subscriptions where tenant_id = ${tenant} and active) as hooks,
        (select count(*)::int from machine_clients where tenant_id = ${tenant} and revoked_at is null) as clients`
        )[0]!;

      // Before: each way works (the HR hook gets past the contract check; this one is unsigned).
      expect(await resolveGitToken(sql, git)).toMatchObject({ kind: "user", tenantId: tenant });
      expect((await scimUsers()).statusCode).toBe(200);
      expect((await hrHook()).json().error).not.toBe("contract_ended");
      await event("Before");
      await deliver();
      expect(hits()).toBe(1);
      const before = await counts();

      // The end takes effect: every machine way in stops; a new event waits.
      await sql`insert into organisation_restrictions (tenant_id, kind, facts, rule, effective_at, imposed_by)
        values (${tenant}, 'termination', 'The organisation gave notice in writing.', 'Terms § 12(4)', now() - interval '1 minute', 'ops@example.test')`;
      expect(await resolveGitToken(sql, git)).toBeNull();
      expect((await scimUsers()).statusCode).toBe(403);
      const refused = await hrHook();
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error).toBe("contract_ended");
      await event("During");
      await deliver();
      expect(hits()).toBe(1);
      const waiting = await sql<
        { status: string }[]
      >`select status from webhook_deliveries where subscription_id = ${subscription} order by created_at desc limit 1`;
      expect(waiting[0]!.status).toBe("pending");

      // Lifted: all of it works again, the waiting delivery goes out, and nothing was deleted or revoked.
      await sql`update organisation_restrictions set lifted_at = now() where tenant_id = ${tenant} and kind = 'termination'`;
      expect((await call(bot, "GET", "/v1/integration-api/people")).statusCode).toBe(200);
      expect((await mcp(token)).statusCode).toBe(200);
      expect(await resolveGitToken(sql, git)).toMatchObject({ kind: "user", tenantId: tenant });
      expect((await scimUsers()).statusCode).toBe(200);
      expect((await hrHook()).json().error).not.toBe("contract_ended");
      await deliver();
      expect(hits()).toBe(2);
      expect(await counts()).toEqual(before);
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });
});
