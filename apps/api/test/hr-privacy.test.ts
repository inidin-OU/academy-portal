import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { F_HR_CREDENTIALS, runHrSync, type HrDeps } from "../src/hr/sync.js";
import { hrIdentityHash, scrubErasedHrPeople } from "../src/hr/privacy.js";
import { eraseUser } from "../src/compliance/privacy.js";
import type { HrPerson } from "../src/hr/source.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function fixture() {
  const org = await signup(ctx.app);
  const person = await addUser(ctx.app, org, "student");
  const other = await addUser(ctx.app, org, "student");
  const tenantId = org.user.tenantId;
  const connectionId = await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    const credentials = JSON.stringify(
      await ctx.services.keyring.sealJson(tx, tenantId, F_HR_CREDENTIALS, {
        clientId: "id",
        clientSecret: "private-secret",
      }),
    );
    const [c] = await tx<{ id: string }[]>`insert into hr_connections (tenant_id, kind, credentials, credentials_hint)
      values (${tenantId}, 'personio', ${credentials}, 'test') returning id`;
    return c!.id;
  });
  const people: HrPerson[] = [person, other].map((p, i) => ({
    externalId: `Person-${i}`,
    email: p.user.email,
    name: p.user.name,
    active: true,
    endDate: null,
    fields: { department: "Research" },
  }));
  const deps: HrDeps = {
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    redis: ctx.services.redis,
    config: loadConfig(),
    source: () => ({ check: async () => "test", people: async () => structuredClone(people) }),
  };
  const preview = await runHrSync(deps, tenantId, { mode: "preview", trigger: "manual" });
  expect((await runHrSync(deps, tenantId, { mode: "apply", trigger: "manual", previewRunId: preview.id })).status).toBe(
    "succeeded",
  );
  const apply = () => runHrSync(deps, tenantId, { mode: "apply", trigger: "manual" });
  const erase = () =>
    ctx.app.inject({ method: "DELETE", url: `/v1/admin/users/${person.user.id}`, headers: bearer(org.token) });
  const exported = () =>
    ctx.app.inject({ method: "GET", url: `/v1/admin/users/${person.user.id}/export`, headers: bearer(org.token) });
  return { org, person, other, tenantId, connectionId, people, deps, preview, apply, erase, exported };
}

describe("HR privacy and erasure", () => {
  it("exports and removes own linked and pre-provisioning history, while retaining another person's rows", async () => {
    const f = await fixture();
    // A preview before provisioning has no user ID and may contain an older email address.
    await ctx.services.sql`update hr_run_items set user_id = null, email = 'previous@old.test'
      where run_id = ${f.preview.id} and external_id = ${f.people[0]!.externalId}`;
    await ctx.services.sql`update hr_run_items set email = ${f.person.user.email}
      where run_id = ${f.preview.id} and user_id = ${f.other.user.id}`;
    const before = await f.exported();
    expect(before.statusCode).toBe(200);
    expect(before.json().hr.links).toMatchObject([{ provider: "personio", externalId: "Person-0" }]);
    expect(before.json().hr.history).toHaveLength(2);
    expect(JSON.stringify(before.json().hr)).toContain("previous@old.test");
    expect(JSON.stringify(before.json().hr)).not.toContain("Person-1");
    expect(JSON.stringify(before.json().hr)).not.toContain("private-secret");
    const erased = await f.erase();
    expect(erased.statusCode).toBe(200);
    expect(erased.json().erasure.deleted).toMatchObject({ hrRunItems: 2, hrPersonLinks: 1 });
    expect((await f.exported()).json().hr).toEqual({ links: [], history: [] });
    expect(await ctx.services.sql`select id from hr_run_items where user_id = ${f.other.user.id}`).toHaveLength(2);
    const rows = await ctx.services.sql`select * from hr_erased_people where connection_id = ${f.connectionId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.identityHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(rows)).not.toContain("Person-0");
    expect(JSON.stringify(rows)).not.toContain(f.person.user.email);
    expect(JSON.stringify(rows)).not.toContain(f.person.user.id);
    f.people[1]!.fields.department = "Still synchronised";
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { suppressed: 1, update: 1 } });
    expect(
      await ctx.services.sql`select id from users where tenant_id = ${f.tenantId} and email = ${f.person.user.email}`,
    ).toHaveLength(0);
    expect(
      await ctx.services.sql`select id from hr_run_items where tenant_id = ${f.tenantId} and external_id = 'Person-0'`,
    ).toHaveLength(0);
    const [other] = await ctx.services.sql`select department from users where id = ${f.other.user.id}`;
    expect(other!.department).toBe("Still synchronised");
  });

  it("does not resurrect a person erased while a provider snapshot is in flight", async () => {
    const f = await fixture();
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
    const pending = f.apply();
    await entered.promise;
    try {
      expect((await f.erase()).statusCode).toBe(200);
    } finally {
      release.resolve();
    }
    expect(await pending).toMatchObject({ status: "succeeded", counts: { suppressed: 1 } });
    expect(
      await ctx.services.sql`select id from users where tenant_id = ${f.tenantId} and email = ${f.person.user.email}`,
    ).toHaveLength(0);
    expect(
      await ctx.services.sql`select id from hr_run_items where tenant_id = ${f.tenantId} and external_id = 'Person-0'`,
    ).toHaveLength(0);
  });

  it("guards legacy erasures before repair, then scrubs their links and preview history", async () => {
    const f = await fixture();
    await ctx.services
      .sql`update hr_run_items set user_id = null where run_id = ${f.preview.id} and external_id = 'Person-0'`;
    await withTenant(ctx.services.sql, { tenantId: f.tenantId }, (tx) => eraseUser(tx, f.person.user.id));
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { suppressed: 1 } });
    await scrubErasedHrPeople(ctx.services.sql, ctx.services.identities);
    expect(
      await ctx.services.sql`select user_id from hr_person_links where user_id = ${f.person.user.id}`,
    ).toHaveLength(0);
    expect(
      await ctx.services.sql`select id from hr_run_items where tenant_id = ${f.tenantId} and external_id = 'Person-0'`,
    ).toHaveLength(0);
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { suppressed: 1 } });
  });

  it("scopes keyed suppression to exact source IDs and enforces tenant isolation and connection ownership", async () => {
    const f = await fixture(),
      other = await fixture();
    const hash = (externalId: string, connectionId = f.connectionId, tenantId = f.tenantId) =>
      hrIdentityHash(ctx.services.identities, tenantId, connectionId, externalId);
    expect(hash("Person-0")).not.toBe(hash("person-0"));
    expect(hash("Person-0")).not.toBe(hash("Person-0", other.connectionId, other.tenantId));
    await f.erase();
    expect(
      await withTenant(ctx.services.sql, { tenantId: other.tenantId }, (tx) => tx`select * from hr_erased_people`),
    ).toHaveLength(0);
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: other.tenantId },
        (tx) => tx`insert into hr_erased_people
      (tenant_id, connection_id, identity_hash) values (${other.tenantId}, ${f.connectionId}, ${hash("foreign")})`,
      ),
    ).rejects.toThrow();
    expect(await other.apply()).toMatchObject({ status: "succeeded" });
  });
});
