import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { dueHrConnections, F_HR_CREDENTIALS, runHrSync, type HrDeps } from "../src/hr/sync.js";
import type { HrPerson } from "../src/hr/source.js";
import { withTenant } from "../src/db/client.js";
import { MemoryMailer } from "../src/mail/mailer.js";
import { updateEmployment } from "../src/modules/teams/management.js";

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

async function setup() {
  const org = await signup(ctx.app);
  const first = await addUser(ctx.app, org, "student");
  const second = await addUser(ctx.app, org, "student");
  const [owner] = await ctx.services.sql<
    { tenantId: string; id: string }[]
  >`select tenant_id, id from users where email = ${`owner@${org.slug}.test`}`;
  const tid = owner!.tenantId;
  const rows = await ctx.services.sql<
    { id: string; email: string }[]
  >`select id, email from users where tenant_id = ${tid} and id <> ${owner!.id} order by email`;
  const people: HrPerson[] = rows.map((r, i) => ({
    externalId: `p${i}`,
    email: r.email,
    name: "Learner",
    active: true,
    endDate: null,
    fields: { department: "Research" },
  }));
  await withTenant(ctx.services.sql, { tenantId: tid }, async (tx) => {
    const creds = JSON.stringify(
      await ctx.services.keyring.sealJson(tx, tid, F_HR_CREDENTIALS, { clientId: "id", clientSecret: "secret" }),
    );
    await tx`insert into hr_connections (tenant_id, kind, credentials, credentials_hint) values (${tid}, 'personio', ${creds}, 'test')`;
  });
  const mailer = new MemoryMailer();
  const deps: HrDeps = {
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    redis: ctx.services.redis,
    config: loadConfig(),
    mailer,
    source: () => ({ check: async () => "test", people: async () => structuredClone(people) }),
  };
  const preview = () => runHrSync(deps, tid, { mode: "preview", trigger: "manual" });
  const apply = (previewRunId?: string) => runHrSync(deps, tid, { mode: "apply", trigger: "manual", previewRunId });
  return { org, tid, rows, people, deps, preview, apply, first, second, mailer };
}

describe("HR acceptance and concurrency", () => {
  it("records HR provenance for equal supplied values but leaves undelivered fields untouched", async () => {
    const f = await setup();
    const id = f.rows[0]!.id;
    await withTenant(ctx.services.sql, { tenantId: f.tid }, (tx) =>
      updateEmployment(
        tx,
        { tenantId: f.tid, actorId: null, userId: id },
        { department: "Research", employeeNumber: "0042" },
        "manual",
      ),
    );
    expect((await f.apply((await f.preview()).id)).status).toBe("succeeded");
    const [person] = await ctx.services.sql`select employment_field_sources from users where id = ${id}`;
    expect(person!.employmentFieldSources).toMatchObject({
      department: { source: "hr" },
      employeeNumber: { source: "manual" },
    });
    const before = person!.employmentFieldSources;
    await f.apply();
    const [again] = await ctx.services.sql`select employment_field_sources from users where id = ${id}`;
    expect(again!.employmentFieldSources).toEqual(before);
  });

  it.each([
    ["spring gap", "2026-03-28T12:00:00Z", "2026-03-29T00:30:00Z", "2026-03-29T01:05:00Z", "2026-03-29T02:05:00Z"],
    [
      "repeated autumn hour",
      "2026-10-24T12:00:00Z",
      "2026-10-24T23:30:00Z",
      "2026-10-25T00:30:00Z",
      "2026-10-25T01:30:00Z",
    ],
    ["missed sweep", "2026-06-01T12:00:00Z", "2026-06-01T23:00:00Z", "2026-06-02T10:00:00Z", "2026-06-02T12:00:00Z"],
  ])("runs once per local day across %s", async (_name, initial, before, due, again) => {
    const f = await setup();
    let clock = new Date(initial);
    f.deps.clock = () => clock;
    await ctx.services
      .sql`update hr_connections set sync_time_zone = 'Europe/Berlin', sync_hour = 2 where tenant_id = ${f.tid}`;
    await f.apply((await f.preview()).id);
    const isDue = async () => (await dueHrConnections(ctx.services.sql, clock)).some((c) => c.tenantId === f.tid);
    clock = new Date(before);
    expect(await isDue()).toBe(false);
    await expect(runHrSync(f.deps, f.tid, { mode: "apply", trigger: "schedule" })).rejects.toMatchObject({
      code: "hr_run_not_due",
    });
    clock = new Date(due);
    expect(await isDue()).toBe(true);
    expect((await runHrSync(f.deps, f.tid, { mode: "apply", trigger: "schedule" })).status).toBe("succeeded");
    clock = new Date(again);
    expect(await isDue()).toBe(false);
    await expect(runHrSync(f.deps, f.tid, { mode: "apply", trigger: "schedule" })).rejects.toMatchObject({
      code: "hr_run_not_due",
    });
  });

  it("uses the organisation's local last employment day", async () => {
    const f = await setup();
    f.deps.clock = () => new Date("2026-06-01T22:30:00Z"); // June 2 in Berlin, June 1 in UTC.
    await ctx.services.sql`update hr_connections set sync_time_zone = 'Europe/Berlin' where tenant_id = ${f.tid}`;
    f.people[0]!.endDate = "2026-06-01";
    expect(await f.apply((await f.preview()).id)).toMatchObject({ status: "succeeded", counts: { deactivate: 1 } });
    const [left] = await ctx.services.sql`select suspended_at from users where id = ${f.rows[0]!.id}`;
    expect(left!.suspendedAt).not.toBeNull();
  });

  it("matches employee numbers without creating duplicates for missing or ambiguous numbers", async () => {
    const f = await setup();
    await ctx.services.sql`update hr_connections set match_by = 'employee_number' where tenant_id = ${f.tid}`;
    expect(await f.preview()).toMatchObject({ counts: { error: 2 } });
    await ctx.services
      .sql`update users set employee_number = '0042' where tenant_id = ${f.tid} and id in ${ctx.services.sql(f.rows.map((r) => r.id))}`;
    f.people[0]!.fields.employeeNumber = "0042";
    expect(await f.preview()).toMatchObject({ counts: { error: 2 } });
    await ctx.services.sql`update users set employee_number = '0043' where id = ${f.rows[1]!.id}`;
    f.people[1]!.fields.employeeNumber = "0043";
    expect(await f.apply((await f.preview()).id)).toMatchObject({ status: "succeeded", counts: { update: 2 } });
    expect(await ctx.services.sql`select user_id from hr_person_links where tenant_id = ${f.tid}`).toHaveLength(2);
  });

  it("uses current administrator rights instead of stale token roles", async () => {
    const f = await setup();
    const former = await addUser(ctx.app, f.org, "org_admin");
    const claims = ctx.app.jwt.decode<{ sub: string }>(former.token)!;
    await ctx.services.sql`update users set roles = '{student}' where id = ${claims.sub}`;
    const res = await ctx.app.inject({ method: "GET", url: "/v1/admin/hr", headers: bearer(former.token) });
    expect(res.statusCode).toBe(403);
  });

  it("requires a current preview and rejects source and portal changes before the first apply", async () => {
    const f = await setup();
    await expect(f.apply()).rejects.toMatchObject({ code: "hr_not_confirmed" });
    const preview = await f.preview();
    expect(preview.status).toBe("succeeded");
    f.people[0]!.fields.department = "Changed";
    expect(await f.apply(preview.id)).toMatchObject({ status: "failed" });
    const next = await f.preview();
    await ctx.services.sql`update users set job_title = 'Manual change' where id = ${f.rows[0]!.id}`;
    expect(await f.apply(next.id)).toMatchObject({ status: "failed" });
    const latest = await f.preview();
    expect(await f.apply(latest.id)).toMatchObject({ status: "succeeded", counts: { update: 2 } });
    const [connection] = await ctx.services.sql`select confirmed_at from hr_connections where tenant_id = ${f.tid}`;
    expect(connection!.confirmedAt).not.toBeNull();
  });

  it("protects small organisations and does not count failed snapshots as missing runs", async () => {
    const f = await setup();
    await f.apply((await f.preview()).id);
    const original = structuredClone(f.people);
    f.people.splice(0);
    expect((await f.apply()).status).toBe("failed");
    expect((await f.apply()).status).toBe("failed");
    expect(f.mailer.sent).toHaveLength(1);
    expect(f.mailer.sent[0]!.text).not.toContain(f.rows[0]!.email);
    const links = await ctx.services.sql`select missing from hr_person_links where tenant_id = ${f.tid}`;
    expect(links.map((l) => l.missing)).toEqual([0, 0]);
    f.people.push(original[0]!);
    expect((await f.apply()).status).toBe("succeeded");
    let [missing] = await ctx.services.sql`select suspended_at from users where id = ${f.rows[1]!.id}`;
    expect(missing!.suspendedAt).toBeNull();
    await f.apply();
    [missing] = await ctx.services.sql`select suspended_at from users where id = ${f.rows[1]!.id}`;
    expect(missing!.suspendedAt).not.toBeNull();
  });

  it("rejects duplicate identities instead of updating one member twice", async () => {
    const f = await setup();
    f.people[1]!.email = f.people[0]!.email;
    expect((await f.preview()).status).toBe("failed");
    expect(await ctx.services.sql`select 1 from hr_person_links where tenant_id = ${f.tid}`).toHaveLength(0);
  });

  it("suspends a confirmed leaver even when a different personnel field has an error", async () => {
    const f = await setup();
    await f.apply((await f.preview()).id);
    await ctx.services.sql`update users set suspended_at = now() where id = ${f.rows[1]!.id}`;
    f.people[0]!.active = false;
    f.people[0]!.managerExternalId = f.people[1]!.externalId;
    expect(await f.apply()).toMatchObject({ status: "succeeded", counts: { deactivate: 1, error: 1 } });
    const [leaver] = await ctx.services.sql`select suspended_at from users where id = ${f.rows[0]!.id}`;
    expect(leaver!.suspendedAt).not.toBeNull();
  });

  it("fences a source read when settings change while it is in flight", async () => {
    const f = await setup();
    const ready = barrier();
    const release = barrier();
    f.deps.source = () => ({
      check: async () => "test",
      people: async () => {
        ready.resolve();
        await release.promise;
        return f.people;
      },
    });
    const pending = f.preview();
    await ready.promise;
    await ctx.services.sql`update hr_connections set revision = revision + 1 where tenant_id = ${f.tid}`;
    release.resolve();
    expect((await pending).status).toBe("failed");
    expect(await ctx.services.sql`select 1 from hr_person_links where tenant_id = ${f.tid}`).toHaveLength(0);
  });

  it("recovers an expired run and prevents the old worker from committing after recovery", async () => {
    const f = await setup();
    const ready = barrier();
    const release = barrier();
    const regular = f.deps.source;
    f.deps.source = () => ({
      check: async () => "test",
      people: async () => {
        ready.resolve();
        await release.promise;
        return f.people;
      },
    });
    const pending = f.preview();
    await ready.promise;
    await ctx.services
      .sql`update hr_runs set lease_expires_at = now() - interval '1 minute' where tenant_id = ${f.tid} and status = 'running'`;
    f.deps.source = regular;
    const next = await f.preview();
    expect(next.status).toBe("succeeded");
    release.resolve();
    expect((await pending).status).toBe("failed");
    expect((await f.apply(next.id)).status).toBe("succeeded");
  });

  it("cannot confirm another organisation's preview", async () => {
    const f = await setup();
    const other = await setup();
    const foreign = await other.preview();
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/admin/hr/run",
      headers: bearer(f.org.token),
      payload: { previewRunId: foreign.id },
    });
    expect(res.statusCode).toBe(409);
  });

  it("creates and verifies an HR account in the same transaction and enforces its tenant domain", async () => {
    const f = await setup();
    const domain = `${f.org.slug}.test`;
    // Use the real domain-verification route to prepare a proven organisational address.
    const response = await ctx.app.inject({
      method: "POST",
      url: "/v1/admin/sso/connections",
      headers: bearer(f.org.token),
      payload: {
        provider: "microsoft",
        name: "HR",
        directoryId: randomUUID(),
        clientId: "client",
        clientSecret: "secret-1234",
      },
    });
    const id = response.json().connection.id;
    await ctx.app.inject({
      method: "POST",
      url: `/v1/admin/sso/connections/${id}/domains`,
      headers: bearer(f.org.token),
      payload: { domain },
    });
    await ctx.services
      .sql`update sso_domains set verified_at = now() where tenant_id = ${f.tid} and domain = ${domain}`;
    const email = `new@${domain}`;
    await expect(
      withTenant(ctx.services.sql, { tenantId: f.tid }, async (tx) => {
        await tx`select hr_org_account(${email}, 'New')`;
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(
      await ctx.services.sql`select id from accounts where tenant_id = ${f.tid} and email = ${email}`,
    ).toHaveLength(0);
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: f.tid },
        (tx) => tx`select hr_org_account('outsider@unproven.test', 'Other')`,
      ),
    ).rejects.toThrow("not proven");
    f.people.push({
      externalId: "new",
      email,
      name: "New",
      active: true,
      endDate: null,
      fields: { department: "Research" },
    });
    expect(await f.apply((await f.preview()).id)).toMatchObject({ status: "succeeded", counts: { create: 1 } });
    const [account] = await ctx.services
      .sql`select email_verified_at from accounts where tenant_id = ${f.tid} and email = ${email}`;
    expect(account!.emailVerifiedAt).not.toBeNull();
  });
});
