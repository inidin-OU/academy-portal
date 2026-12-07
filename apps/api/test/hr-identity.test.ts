import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { F_HR_CREDENTIALS, runHrSync, type HrDeps } from "../src/hr/sync.js";
import { flushHrIdentities, writeHrIdentity } from "../src/hr/identity.js";
import { createAuthToken, peekAuthToken } from "../src/auth/tokens.js";
import { revokedAccountKey } from "../src/auth/plugin.js";
import type { HrPerson } from "../src/hr/source.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
async function fixture() {
  const org = await signup(ctx.app),
    member = await addUser(ctx.app, org, "student");
  const tid = org.user.tenantId,
    id = member.user.id;
  const [user] = await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id=${id}`;
  const accountId = user!.accountId;
  await withTenant(ctx.services.sql, { tenantId: tid }, async (tx) => {
    const credentials = JSON.stringify(
      await ctx.services.keyring.sealJson(tx, tid, F_HR_CREDENTIALS, { clientId: "id", clientSecret: "secret" }),
    );
    await tx`insert into hr_connections (tenant_id,kind,credentials,credentials_hint,identity_owned_fields)
      values (${tid},'personio',${credentials},'test','{firstName,lastName,email}')`;
  });
  const people: HrPerson[] = [
    {
      externalId: "p1",
      email: member.user.email,
      name: "Marie Anne van Example",
      firstName: "Marie Anne",
      lastName: "van Example",
      active: true,
      endDate: null,
      fields: { department: "Research" },
    },
  ];
  const deps: HrDeps = {
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    redis: ctx.services.redis,
    config: loadConfig(),
    source: () => ({ check: async () => "test", people: async () => structuredClone(people) }),
  };
  const preview = () => runHrSync(deps, tid, { mode: "preview", trigger: "manual" });
  const apply = (previewRunId?: string) => runHrSync(deps, tid, { mode: "apply", trigger: "manual", previewRunId });
  const confirm = async () => expect((await apply((await preview()).id)).status).toBe("succeeded");
  const row = async () => (await ctx.services.sql`select * from users where id=${id}`)[0]!;
  const account = async () => (await ctx.services.sql`select * from accounts where id=${accountId}`)[0]!;
  const prove = async () => {
    const domain = `${org.slug}.test`;
    const response = await ctx.app.inject({
      method: "POST",
      url: "/v1/admin/sso/connections",
      headers: bearer(org.token),
      payload: {
        provider: "microsoft",
        name: "HR",
        directoryId: randomUUID(),
        clientId: "client",
        clientSecret: "secret-1234",
      },
    });
    const connection = response.json().connection.id;
    await ctx.app.inject({
      method: "POST",
      url: `/v1/admin/sso/connections/${connection}/domains`,
      headers: bearer(org.token),
      payload: { domain },
    });
    await ctx.services.sql`update sso_domains set verified_at=now() where tenant_id=${tid} and domain=${domain}`;
    return `changed@${domain}`;
  };
  return { org, member, tid, id, accountId, people, deps, preview, apply, confirm, row, account, prove };
}

describe("HR identity ownership", () => {
  it("previews without writes, preserves compound names and records stable per-field provenance", async () => {
    const f = await fixture();
    const before = await f.row();
    const preview = await f.preview();
    expect(preview).toMatchObject({ status: "succeeded", counts: { update: 1 } });
    expect((await f.row()).firstName).toBe(before.firstName);
    expect((await f.apply(preview.id)).status).toBe("succeeded");
    const after = await f.row();
    expect(after).toMatchObject({
      firstName: "Marie Anne",
      lastName: "van Example",
      name: "Marie Anne van Example",
      identityFieldSources: { firstName: { source: "hr" }, lastName: { source: "hr" }, email: { source: "hr" } },
    });
    expect((await f.account()).name).toBe(after.name);
    await f.apply();
    expect((await f.row()).identityFieldSources).toEqual(after.identityFieldSources);
    const view = await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(f.member.token) });
    expect(view.json().identityManagement).toMatchObject({ managedFields: ["firstName", "lastName", "email"] });
    const exports = await ctx.app.inject({ method: "GET", url: "/v1/me/export", headers: bearer(f.member.token) });
    expect(exports.json().profile.identityFieldSources).toEqual(after.identityFieldSources);
  });

  it("blocks admin, self-service and direct name changes but releases individual fields", async () => {
    const f = await fixture();
    await f.confirm();
    const self = await ctx.app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(f.member.token),
      payload: { name: "Other Name" },
    });
    expect(self.statusCode).toBe(409);
    const admin = await ctx.app.inject({
      method: "PATCH",
      url: `/v1/users/${f.id}/profile`,
      headers: bearer(f.org.token),
      payload: { firstName: "Other", lastName: "Name" },
    });
    expect(admin.statusCode).toBe(409);
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: f.tid },
        (tx) => tx`update users set name='Bypass Name' where id=${f.id}`,
      ),
    ).rejects.toMatchObject({ code: "AC003" });
    expect(
      (
        await ctx.app.inject({
          method: "PATCH",
          url: "/v1/me",
          headers: bearer(f.member.token),
          payload: { interests: "Databases", locale: "de" },
        })
      ).statusCode,
    ).toBe(200);
    await ctx.services
      .sql`update hr_connections set identity_owned_fields='{firstName,email}' where tenant_id=${f.tid}`;
    expect(
      (
        await ctx.app.inject({
          method: "PATCH",
          url: "/v1/me",
          headers: bearer(f.member.token),
          payload: { lastName: "Manual" },
        })
      ).statusCode,
    ).toBe(200);
    expect(await f.row()).toMatchObject({
      firstName: "Marie Anne",
      lastName: "Manual",
      identityFieldSources: { lastName: { source: "manual" } },
    });
    expect((await f.account()).name).toBe("Marie Anne Manual");
    await f.apply();
    expect((await f.row()).lastName).toBe("Manual");
  });

  it("retains HR-owned name components in SCIM updates", async () => {
    const f = await fixture();
    await f.confirm();
    await ctx.services
      .sql`update hr_connections set identity_owned_fields='{firstName,email}' where tenant_id=${f.tid}`;
    const issued = await ctx.app.inject({
      method: "POST",
      url: "/v1/admin/scim/tokens",
      headers: bearer(f.org.token),
      payload: { name: "HR test" },
    });
    expect(issued.statusCode).toBe(201);
    const response = await ctx.app.inject({
      method: "PATCH",
      url: `/scim/v2/Users/${f.id}`,
      headers: bearer(issued.json().secret),
      payload: { Operations: [{ op: "replace", path: "name.formatted", value: "Directory Family" }] },
    });
    expect(response.statusCode).toBe(200);
    expect(await f.row()).toMatchObject({
      firstName: "Marie Anne",
      lastName: "Family",
      identityFieldSources: { lastName: { source: "scim" } },
    });
  });

  it("commits email in both records, invalidates old links and retries directory/session effects after an outage", async () => {
    const f = await fixture();
    await f.confirm();
    const email = await f.prove();
    const link = await withTenant(ctx.services.sql, { tenantId: f.tid }, (tx) =>
      createAuthToken(tx, f.deps.config.cell.id, { userId: f.id, tenantId: f.tid, purpose: "invite" }),
    );
    f.people[0]!.email = email;
    const replace = vi
      .spyOn(ctx.services.identities, "replace")
      .mockRejectedValueOnce(new Error("directory temporarily unavailable"));
    try {
      expect((await f.apply()).status).toBe("succeeded");
      expect((await f.row()).email).toBe(email);
      expect((await f.account()).email).toBe(email);
      expect(await peekAuthToken(ctx.services.sql, link, "invite")).toBeNull();
      expect(await ctx.services.sql`select 1 from hr_identity_pending where user_id=${f.id}`).toHaveLength(1);
      const status = await ctx.app.inject({ method: "GET", url: "/v1/admin/hr", headers: bearer(f.org.token) });
      expect(status.json().connection.identityUpdatesPending).toBe(1);
      expect(
        (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(f.member.token) })).statusCode,
      ).toBe(401);
    } finally {
      replace.mockRestore();
    }
    // Retrying older work must not lower a later password-reset/sign-out cutoff.
    const later = Math.floor(Date.now() / 1000) + 120;
    await ctx.services.redis.set(revokedAccountKey(f.accountId), String(later), "EX", 600);
    await flushHrIdentities(f.deps, f.tid);
    expect(await ctx.services.redis.get(revokedAccountKey(f.accountId))).toBe(String(later));
    expect(await ctx.services.identities.find(f.member.user.email)).not.toContainEqual(
      expect.objectContaining({ userId: f.id }),
    );
    expect(await ctx.services.identities.find(email)).toContainEqual(
      expect.objectContaining({ userId: f.id, tenantId: f.tid }),
    );
    expect(await ctx.services.sql`select 1 from hr_identity_pending where user_id=${f.id}`).toHaveLength(0);
    await flushHrIdentities(f.deps, f.tid);
    await ctx.services.redis.del(revokedAccountKey(f.accountId));
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(f.member.token) })).statusCode,
    ).toBe(401);
  });

  it("rejects unproven/conflicting addresses without losing a confirmed exit", async () => {
    const f = await fixture();
    await f.confirm();
    f.people[0]!.email = "outside@unproven.test";
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { error: 1 } });
    expect((await f.account()).email).toBe(f.member.user.email);
    await f.prove();
    f.people[0]!.email = f.org.user.email;
    f.people[0]!.active = false;
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { deactivate: 1 } });
    expect((await f.row()).suspendedAt).not.toBeNull();
    expect((await f.account()).email).toBe(f.member.user.email);
  });

  it("rolls back account, membership and pending work together and rejects another tenant", async () => {
    const f = await fixture(),
      foreign = await fixture();
    await f.confirm();
    const email = await f.prove();
    await expect(
      withTenant(ctx.services.sql, { tenantId: f.tid }, async (tx) => {
        await writeHrIdentity(tx, f.tid, f.id, {
          values: { email, firstName: "Rollback" },
          changedFields: ["email", "firstName"],
          actorId: null,
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect((await f.account()).email).toBe(f.member.user.email);
    expect((await f.row()).firstName).toBe("Marie Anne");
    expect(await ctx.services.sql`select 1 from hr_identity_pending where user_id=${f.id}`).toHaveLength(0);
    await expect(
      withTenant(ctx.services.sql, { tenantId: foreign.tid }, (tx) =>
        writeHrIdentity(tx, foreign.tid, f.id, {
          values: { firstName: "Foreign" },
          changedFields: ["firstName"],
          actorId: null,
        }),
      ),
    ).rejects.toMatchObject({ code: "hr_identity_scope" });
    const erased = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${f.id}`,
      headers: bearer(f.org.token),
    });
    expect(erased.statusCode).toBe(200);
    expect((await f.row()).identityFieldSources).toEqual({});
  });
});
