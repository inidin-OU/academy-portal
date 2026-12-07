import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse, JobProfile, JobSkill, SkillDevelopment, SkillMatrix } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { exportUserData, eraseUser } from "../src/compliance/privacy.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (
  u: AuthResponse | null,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: u ? bearer(u.token) : {}, ...(payload ? { payload } : {}) });
async function fixture() {
  const owner = await signup(ctx.app),
    lead = await addUser(ctx.app, owner, "student"),
    learner = await addUser(ctx.app, owner, "student"),
    outsider = await addUser(ctx.app, owner, "trainer");
  const p = await call(owner, "PATCH", "/v1/admin/employment/" + learner.user.id, {
    managerId: lead.user.id,
    jobTitle: "Engineer",
    department: "Operations",
  });
  expect(p.statusCode, p.body).toBe(200);
  const s = await call(owner, "POST", "/v1/job-profiles/skills", {
    key: "incident-response",
    name: "Incident response",
  });
  expect(s.statusCode, s.body).toBe(201);
  const skill = s.json().skill as JobSkill;
  const profile = await makeProfile(owner, skill.id);
  const a = await call(lead, "PUT", `/v1/skill-development/${learner.user.id}/profile`, {
    profileId: profile.id,
    previousProfileId: null,
  });
  expect(a.statusCode, a.body).toBe(200);
  return { owner, lead, learner, outsider, skill, profile };
}
async function makeProfile(owner: AuthResponse, skillId: string, name = "Operations") {
  const r = await call(owner, "POST", "/v1/job-profiles", {
    name,
    description: "Respond independently",
    targets: [{ skillId, level: 3 }],
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().profile as JobProfile;
}
async function view(actor: AuthResponse, target: AuthResponse) {
  const r = await call(actor, "GET", "/v1/skill-development/" + target.user.id);
  expect(r.statusCode, r.body).toBe(200);
  expect(r.headers["cache-control"]).toBe("no-store");
  return r.json() as SkillDevelopment;
}
const assess = (
  f: Awaited<ReturnType<typeof fixture>>,
  level = 3,
  previousId: string | null = null,
  extra: object = {},
) =>
  call(f.lead, "POST", `/v1/skill-development/${f.learner.user.id}/assessments`, {
    skillId: f.skill.id,
    level,
    previousId,
    reason: "Observed an incident exercise",
    ...extra,
  });

describe("job profiles and professional assessments", () => {
  it("allows an existing audit writer to finish its tenant FK insert while a profile edit waits", async () => {
    const f = await fixture();
    let release!: () => void, ready!: (pid: number) => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<number>((resolve) => {
      ready = resolve;
    });
    const writer = withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('audit:' || ${f.owner.user.tenantId}))`;
      const [backend] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      ready(backend!.pid);
      await gate;
      // The FK needs KEY SHARE on the tenant; the profile edit must not prevent it while waiting on this transaction.
      await tx`insert into skills(tenant_id,key,name) values(${f.owner.user.tenantId},'parallel-skill','Parallel skill')`;
    });
    const pid = await started;
    const edit = Promise.resolve(
      call(f.owner, "PUT", "/v1/job-profiles/" + f.profile.id, { ...f.profile, name: "Updated" }),
    );
    let waiting = false;
    try {
      for (let i = 0; i < 100; i++) {
        const rows = await ctx.services.sql`select pid from pg_stat_activity where ${pid}=any(pg_blocking_pids(pid))`;
        if (rows.length) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } finally {
      release();
    }
    const [, response] = await Promise.all([writer, edit]);
    expect(waiting).toBe(true);
    expect(response.statusCode, response.body).toBe(200);
  });
  it("separates unknown professional levels from learning probabilities and exposes the shared skill catalogue", async () => {
    const f = await fixture(),
      tenantId = f.owner.user.tenantId;
    // Practice from AI-written questions moved the learner's own estimate only (ADR 0272): staff see none.
    await ctx.services
      .sql`insert into mastery(tenant_id,user_id,skill_id,p_mastery,evidence_count) values(${tenantId},${f.learner.user.id},${f.skill.id},0.99,12)`;
    expect((await view(f.learner, f.learner)).skills[0]).toMatchObject({ learningEstimate: null, learningEvidence: 0 });
    await ctx.services
      .sql`update mastery set staff_p_mastery=0.99,staff_evidence_count=12 where user_id=${f.learner.user.id}`;
    const v = await view(f.learner, f.learner);
    expect(v.person).toMatchObject({ jobTitle: "Engineer", profileId: f.profile.id });
    expect(v.skills[0]).toMatchObject({
      status: "unknown",
      level: null,
      target: 3,
      learningEstimate: 0.99,
      learningEvidence: 12,
    });
    expect(v.canAssess).toBe(false);
    expect(v.canAssign).toBe(false);
    const skills = (await call(f.owner, "GET", "/v1/skills")).json().skills;
    expect(skills.some((s: JobSkill) => s.id === f.skill.id)).toBe(true);
    expect(
      (await call(f.owner, "POST", "/v1/job-profiles/skills", { key: f.skill.key, name: "Overwrite" })).statusCode,
    ).toBe(409);
  });
  it("records rationale and reviewer, replaces the current assessment, and rejects stale concurrent submissions", async () => {
    const f = await fixture();
    const first = await assess(f, 2);
    expect(first.statusCode, first.body).toBe(201);
    expect((await view(f.learner, f.learner)).skills[0]).toMatchObject({ level: 2, status: "gap" });
    const id = first.json().id;
    const parallel = await Promise.all([assess(f, 3, id), assess(f, 4, id)]);
    expect(parallel.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const v = await view(f.lead, f.learner);
    expect(v.skills[0]!.status).toBe("met");
    expect(v.history).toHaveLength(2);
    expect(v.history[0]).toMatchObject({ assessorId: f.lead.user.id, reason: "Observed an incident exercise" });
    const logs = await ctx.services
      .sql`select action,details from audit_log where tenant_id=${f.owner.user.tenantId} and action='skill.assessed'`;
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs)).not.toContain("Observed an incident exercise");
    expect(logs[0]!.details).not.toHaveProperty("level");
  });
  it("treats expiry and withdrawal as unknown, never falling back to an older passing assessment", async () => {
    const f = await fixture();
    const first = (await assess(f, 5)).json().id;
    const second = await assess(f, 2, first, { validUntil: "2099-12-31" });
    expect(second.statusCode, second.body).toBe(201);
    const id = second.json().id;
    await ctx.services.sql`update skill_assessments set valid_until='2000-01-01' where id=${id}`;
    expect((await view(f.learner, f.learner)).skills[0]).toMatchObject({
      status: "expired",
      level: null,
      latestId: id,
    });
    const url = `/v1/skill-development/${f.learner.user.id}/assessments/${id}/withdraw`;
    expect((await call(f.lead, "POST", url, { reason: "Invalid observation" })).statusCode).toBe(200);
    expect((await call(f.lead, "POST", url, { reason: "Retry" })).statusCode).toBe(200);
    const v = await view(f.learner, f.learner);
    expect(v.skills[0]).toMatchObject({ status: "withdrawn", level: null });
    expect(v.history[0]!.withdrawalReason).toBe("Invalid observation");
    expect((await assess(f, 3, id, { validUntil: "2000-01-01" })).statusCode).toBe(400);
    expect((await assess(f, 3, id, { validUntil: "2099-02-30" })).statusCode).toBe(400);
  });
  it("denies self-assessment, unrelated staff and other tenants even with known identifiers", async () => {
    const f = await fixture(),
      other = await signup(ctx.app);
    expect((await call(f.outsider, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    expect((await call(other, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    expect((await call(other, "PUT", "/v1/job-profiles/" + f.profile.id, { ...f.profile })).statusCode).toBe(404);
    expect(
      (
        await call(f.learner, "POST", `/v1/skill-development/${f.learner.user.id}/assessments`, {
          skillId: f.skill.id,
          level: 5,
          previousId: null,
          reason: "Me",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(f.lead, "POST", "/v1/job-profiles", {
          name: "Unauthorized",
          targets: [{ skillId: f.skill.id, level: 3 }],
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(f.owner, "POST", "/v1/job-profiles", {
          name: "Duplicate",
          targets: [
            { skillId: f.skill.id, level: 3 },
            { skillId: f.skill.id, level: 4 },
          ],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(f.owner, "POST", "/v1/job-profiles", {
          name: "Invalid",
          targets: [{ skillId: f.skill.id, level: 6 }],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(other, "POST", "/v1/job-profiles", {
          name: "Foreign skill",
          targets: [{ skillId: f.skill.id, level: 3 }],
        })
      ).statusCode,
    ).toBe(404);
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: other.user.tenantId },
        (tx) =>
          tx`insert into job_profile_assignments(tenant_id,user_id,profile_id) values(${other.user.tenantId},${other.user.id},${f.profile.id})`,
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
  it("uses current management and role data, immediately removing access after reassignment", async () => {
    const f = await fixture();
    expect((await view(f.lead, f.learner)).canAssess).toBe(true);
    await call(f.owner, "PATCH", "/v1/admin/employment/" + f.learner.user.id, { managerId: f.outsider.user.id });
    expect((await call(f.lead, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    expect((await assess(f)).statusCode).toBe(404);
    expect((await view(f.outsider, f.learner)).canAssess).toBe(true);
    const secondAdmin = await addUser(ctx.app, f.owner, "org_admin");
    await ctx.services.sql`update users set roles=array['student']::text[] where id=${secondAdmin.user.id}`;
    expect((await call(secondAdmin, "PUT", "/v1/job-profiles/" + f.profile.id, f.profile)).statusCode).toBe(403);
    expect((await call(secondAdmin, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    const lowToken = ctx.app.jwt.sign({
      sub: f.owner.user.id,
      tid: f.owner.user.tenantId,
      roles: ["student"],
      name: "Limited",
      email: f.owner.user.email,
      via: "access_token",
    });
    const low = { ...f.owner, token: lowToken };
    expect((await call(low, "GET", "/v1/job-profiles")).json().canManage).toBe(false);
    expect((await call(low, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    const paused = vi.spyOn(ctx.app, "adminPaused").mockResolvedValue(true);
    try {
      expect((await call(f.owner, "GET", "/v1/job-profiles")).json().canManage).toBe(false);
      expect((await call(f.owner, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
      expect((await call(f.owner, "PUT", "/v1/job-profiles/" + f.profile.id, f.profile)).json().error).toBe(
        "two_factor_required",
      );
    } finally {
      paused.mockRestore();
    }
  });
  it("includes team leads and deputies, filters the matrix and excludes inactive or external people", async () => {
    const f = await fixture(),
      team = (await call(f.owner, "POST", "/v1/teams", { name: "Team Delta" })).json().team;
    await call(f.owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [f.learner.user.id] });
    await call(f.owner, "PUT", `/v1/teams/${team.id}/leads`, {
      leads: [{ userId: f.outsider.user.id, kind: "deputy" }],
    });
    const url = `/v1/skill-development/matrix?profileId=${f.profile.id}&teamId=${team.id}&limit=1`;
    const r = await call(f.outsider, "GET", url);
    expect(r.statusCode, r.body).toBe(200);
    const m = r.json() as SkillMatrix;
    expect(m.total).toBe(1);
    expect(m.people[0]!.person.userId).toBe(f.learner.user.id);
    expect((await call(f.outsider, "GET", url + "&offset=1")).json().people).toEqual([]);
    expect((await call(f.outsider, "GET", url + "&search=Other")).json().total).toBe(0);
    for (const state of ["external", "suspended", "erased"] as const) {
      await ctx.services
        .sql`update users set external=${state === "external"},suspended_at=${state === "suspended" ? new Date() : null},erased_at=${state === "erased" ? new Date() : null} where id=${f.learner.user.id}`;
      expect((await call(f.owner, "GET", url)).json().total).toBe(0);
      expect((await call(f.owner, "GET", "/v1/skill-development/" + f.learner.user.id)).statusCode).toBe(404);
    }
    await ctx.services
      .sql`update users set external=false,suspended_at=null,erased_at=null where id=${f.learner.user.id}`;
    await call(f.owner, "PUT", `/v1/teams/${team.id}/leads`, { leads: [] });
    expect((await call(f.outsider, "GET", url)).statusCode).toBe(403);
  });
  it("revises targets atomically, rejects lost updates and suspends archived targets without deleting history", async () => {
    const f = await fixture();
    await assess(f, 3);
    const next = { ...f.profile, targets: [{ skillId: f.skill.id, level: 4 }] };
    const results = await Promise.all([
      call(f.owner, "PUT", "/v1/job-profiles/" + f.profile.id, next),
      call(f.owner, "PUT", "/v1/job-profiles/" + f.profile.id, next),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    let p = results.find((r) => r.statusCode === 200)!.json().profile as JobProfile;
    expect((await view(f.learner, f.learner)).skills[0]).toMatchObject({ target: 4, level: 3, status: "gap" });
    const archived = await call(f.owner, "PUT", "/v1/job-profiles/" + p.id, { ...p, active: false });
    expect(archived.statusCode, archived.body).toBe(200);
    p = archived.json().profile;
    const v = await view(f.learner, f.learner);
    expect(v.skills).toEqual([]);
    expect(v.history).toHaveLength(1);
    expect(v.profile!.active).toBe(false);
    expect((await assess(f, 5, v.history[0]!.id)).statusCode).toBe(404);
    expect(
      (
        await call(f.owner, "PUT", `/v1/skill-development/${f.outsider.user.id}/profile`, {
          profileId: p.id,
          previousProfileId: null,
        })
      ).statusCode,
    ).toBe(404);
    await call(f.owner, "PUT", "/v1/job-profiles/" + p.id, { ...p, active: true });
    expect((await view(f.learner, f.learner)).skills[0]!.status).toBe("gap");
  });
  it("protects profile assignments from concurrent replacement and preserves employment fields", async () => {
    const f = await fixture(),
      p = await makeProfile(f.owner, f.skill.id, "Another role");
    const url = `/v1/skill-development/${f.learner.user.id}/profile`;
    const changes = await Promise.all([
      call(f.lead, "PUT", url, { profileId: p.id, previousProfileId: f.profile.id }),
      call(f.lead, "PUT", url, { profileId: null, previousProfileId: f.profile.id }),
    ]);
    expect(changes.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const v = await view(f.learner, f.learner);
    expect(v.person.jobTitle).toBe("Engineer");
    const current = v.person.profileId;
    expect((await call(f.lead, "PUT", url, { profileId: null, previousProfileId: current })).statusCode).toBe(200);
    expect((await view(f.learner, f.learner)).profile).toBeNull();
  });
  it("exports personal targets and assessments and erases subject data and reviewer attribution", async () => {
    const f = await fixture();
    await assess(f);
    const exported = await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
      exportUserData(tx, f.owner.user.tenantId, f.learner.user.id, ctx.services.keyring),
    );
    expect(exported.management).toMatchObject({
      jobProfiles: [{ profileId: f.profile.id }],
      skillAssessments: [{ skillId: f.skill.id, level: 3 }],
    });
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) => eraseUser(tx, f.lead.user.id));
    const v = await view(f.owner, f.learner);
    expect(v.history[0]).toMatchObject({ assessorId: null, reason: "", assessorName: null });
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) => eraseUser(tx, f.learner.user.id));
    expect(await ctx.services.sql`select id from skill_assessments where user_id=${f.learner.user.id}`).toHaveLength(0);
    expect(
      await ctx.services.sql`select user_id from job_profile_assignments where user_id=${f.learner.user.id}`,
    ).toHaveLength(0);
  });
  it("uses the same scope through MCP and keeps protected responses out of shared caches", async () => {
    const f = await fixture();
    const token = (await call(f.lead, "POST", "/v1/me/tokens", { name: "Skills" })).json().secret;
    const rpc = async (name: string, args: object) =>
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/mcp",
          headers: bearer(token),
          payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
        })
      ).json().result;
    const ok = await rpc("skill_development", { userId: f.learner.user.id });
    expect(ok.isError).not.toBe(true);
    const denied = await rpc("skill_development", { userId: f.outsider.user.id });
    expect(denied.isError).toBe(true);
    await call(f.owner, "PATCH", "/v1/admin/employment/" + f.learner.user.id, { managerId: null });
    expect((await rpc("skill_development", { userId: f.learner.user.id })).isError).toBe(true);
    for (const url of [
      "/v1/job-profiles",
      "/v1/skill-development/matrix",
      "/v1/skill-development/" + f.learner.user.id,
    ]) {
      const response = await call(null, "GET", url);
      expect(response.statusCode).toBe(401);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });
});
