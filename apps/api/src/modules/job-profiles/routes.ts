/** Job profile and skill development routes, with the staff estimate routes registered first. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  SaveJobProfile,
  ReviseJobProfile,
  CreateJobSkill,
  AssignJobProfile,
  RecordSkillAssessment,
  WithdrawSkillAssessment,
  SkillMatrixQuery,
  type JobProfileOptions,
  type SkillDevelopment,
  type SkillMatrix,
  type SkillPerson,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { requirePermission } from "../../auth/plugin.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import * as repo from "./repo.js";
import { mayDecide, staffEstimateRoutes, staffEstimateState } from "./staff-estimate.js";

const Id = z.object({ id: z.uuid() });
const User = z.object({ userId: z.uuid() });
const conflict = () => new HttpError(409, "skill_profile_conflict", "The data changed. Reload before saving.");
/** Creates a job profile, or changes one at the given revision; administrators only. */
async function save(tx: Tx, s: repo.Scope, body: z.infer<typeof SaveJobProfile>, id?: string, revision?: number) {
  if (!s.admin) throw forbidden();
  if (new Set(body.targets.map((t) => t.skillId)).size !== body.targets.length)
    throw new HttpError(400, "duplicate_skill_target", "Use each skill once.");
  const skills = await tx`select id from skills where id in ${tx(body.targets.map((t) => t.skillId))}`;
  if (skills.length !== body.targets.length) throw notFound("skill");
  if (id) {
    const [p] = await tx<{ revision: number }[]>`select revision from job_profiles where id=${id}`;
    if (!p) throw notFound("profile");
    if (p.revision !== revision) throw conflict();
    await tx`update job_profiles set name=${body.name},description=${body.description},active=${body.active},
      revision=revision+1,updated_at=now() where id=${id}`;
    await tx`delete from job_profile_targets where profile_id=${id}`;
  } else {
    const [p] = await tx<{ id: string }[]>`insert into job_profiles(tenant_id,name,description,active)
      values(${s.tenantId},${body.name},${body.description},${body.active}) returning id`;
    id = p!.id;
  }
  for (const t of body.targets)
    await tx`insert into job_profile_targets(tenant_id,profile_id,skill_id,level) values(${s.tenantId},${id},${t.skillId},${t.level})`;
  await audit(tx, {
    tenantId: s.tenantId,
    actorId: s.id,
    action: "job_profile.saved",
    target: "job_profile:" + id,
    details: { revision: revision ? revision + 1 : 1, active: body.active, targets: body.targets.length },
  });
  return { profile: (await repo.profiles(tx)).find((p) => p.id === id)! };
}

/** Runs a route's work in the reader's organisation with their scope: a write locks the organisation for update. */
type Run = <T>(
  req: FastifyRequest,
  write: boolean,
  fn: (tx: Tx, s: repo.Scope, paused: boolean) => Promise<T>,
) => Promise<T>;

/** What the route groups share: built once per registration. */
interface JobProfileRouteContext {
  run: Run;
  signedIn: { preHandler: FastifyInstance["authenticate"][] };
  admins: { preHandler: FastifyInstance["authenticate"][] };
}

/** Job profiles, skills and skill development: profiles for HR administrators, development for managers. */
export async function jobProfileRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const signedIn = { preHandler: [app.authenticate] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageHr")] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  await staffEstimateRoutes(app, { sql });
  async function run<T>(
    req: FastifyRequest,
    write: boolean,
    fn: (tx: Tx, s: repo.Scope, paused: boolean) => Promise<T>,
  ) {
    const paused = await app.adminPaused(req.user);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      // Serialize with the learning standards (LTI, cmi5), employment and erasure, but permit FK key-share locks:
      // other audited writers must be able to finish while we wait on the audit chain.
      if (write) await tx`select id from tenants where id=${req.user.tid} for no key update`;
      else await tx`select id from tenants where id=${req.user.tid} for share`;
      const scope = await repo.actorScope(tx, req.user, paused);
      return fn(tx, scope, paused);
    });
  }
  const ctx: JobProfileRouteContext = { run, signedIn, admins };
  registerProfileRoutes(app, ctx);
  registerSkillDevelopmentRoutes(app, ctx);
  registerAssessmentRoutes(app, ctx);
}

/** Profiles and skills: the options, saving a profile and adding a skill. */
function registerProfileRoutes(app: FastifyInstance, { run, signedIn, admins }: JobProfileRouteContext) {
  app.get("/v1/job-profiles", signedIn, (req) =>
    run(req, false, async (tx, s): Promise<JobProfileOptions> => {
      const teams = await tx<{ id: string; name: string }[]>`select t.id,t.name from teams t where ${s.admin}
      or exists(select 1 from team_members m where m.team_id=t.id and m.user_id in (select user_id from managed_training_users(${s.id})))
      order by t.name,t.id`;
      return {
        profiles: await repo.profiles(tx),
        skills: await tx`select id,key,name from skills order by name,id`,
        canManage: s.admin,
        canReview: s.admin || s.managed.length > 0,
        teams,
      };
    }),
  );
  app.post("/v1/job-profiles", admins, async (req, reply) => {
    const body = parseBody(SaveJobProfile, req.body);
    return reply.code(201).send(await run(req, true, (tx, s) => save(tx, s, body)));
  });
  app.put("/v1/job-profiles/:id", admins, (req) => {
    const { id } = Id.parse(req.params),
      body = parseBody(ReviseJobProfile, req.body);
    return run(req, true, (tx, s) => save(tx, s, body, id, body.revision));
  });
  app.post("/v1/job-profiles/skills", admins, async (req, reply) => {
    const body = parseBody(CreateJobSkill, req.body);
    const result = await run(req, true, async (tx, s) => {
      if (!s.admin) throw forbidden();
      const [skill] = await tx<
        { id: string; key: string; name: string }[]
      >`insert into skills(tenant_id,key,name) values(${s.tenantId},${body.key},${body.name})
        on conflict(tenant_id,key) do nothing returning id,key,name`;
      if (!skill) throw new HttpError(409, "skill_key_exists", "This skill key already exists.");
      await audit(tx, {
        tenantId: s.tenantId,
        actorId: s.id,
        action: "job_profile.skill_created",
        target: "skill:" + skill.id,
      });
      return { skill };
    });
    return reply.code(201).send(result);
  });
}

/** A manager's skill matrix, one person's development and their profile. */
function registerSkillDevelopmentRoutes(app: FastifyInstance, { run, signedIn }: JobProfileRouteContext) {
  app.get("/v1/skill-development/matrix", signedIn, (req) => {
    const q = SkillMatrixQuery.parse(req.query);
    return run(req, false, async (tx, s, paused): Promise<SkillMatrix> => {
      if (!s.admin && !s.managed.length) throw forbidden();
      const state = await staffEstimateState(tx, s.tenantId);
      const filter = tx`not u.external and u.erased_at is null and u.suspended_at is null
        and (${s.admin} or u.id in (select user_id from managed_training_users(${s.id})))
        and (${q.profileId ?? null}::uuid is null or a.profile_id=${q.profileId ?? null})
        and (${q.teamId ?? null}::uuid is null or exists(select 1 from team_members m where m.team_id=${q.teamId ?? null} and m.user_id=u.id))
        and (${q.search}='' or strpos(lower(u.name||' '||coalesce(u.job_title,'')||' '||coalesce(u.department,'')),lower(${q.search}))>0)`;
      const [count] = await tx<
        { total: number }[]
      >`select count(*)::int as total from users u left join job_profile_assignments a on a.user_id=u.id where ${filter}`;
      const people = await tx<SkillPerson[]>`select u.id as user_id,u.name,u.job_title,u.department,a.profile_id
        from users u left join job_profile_assignments a on a.user_id=u.id where ${filter} order by u.name,u.id limit ${q.limit} offset ${q.offset}`;
      const profiles = await repo.profiles(tx),
        gaps = await repo.gaps(tx, people, s.id, state === "shown");
      return {
        people: people.map((person) => ({
          person,
          profile: profiles.find((p) => p.id === person.profileId) ?? null,
          skills: gaps.get(person.userId) ?? [],
        })),
        total: count!.total,
        offset: q.offset,
        limit: q.limit,
        staffEstimate: state,
        canDecideStaffEstimate: mayDecide(req.user, paused),
      };
    });
  });
  app.get("/v1/skill-development/:userId", signedIn, (req) => {
    const { userId } = User.parse(req.params);
    return run(req, false, async (tx, s, paused): Promise<SkillDevelopment> => {
      const person = await repo.person(tx, s, userId),
        profiles = await repo.profiles(tx),
        history = await repo.history(tx, userId);
      // The person's own view always has their estimate (ADR 0328).
      const state = userId === s.id ? "shown" : await staffEstimateState(tx, s.tenantId);
      return {
        person,
        profile: profiles.find((p) => p.id === person.profileId) ?? null,
        skills: (await repo.gaps(tx, [person], s.id, state === "shown")).get(userId) ?? [],
        history: history.slice(0, 100),
        historyTruncated: history.length > 100,
        canAssess: userId !== s.id && (s.admin || s.managed.includes(userId)),
        canAssign: s.admin || s.managed.includes(userId),
        staffEstimate: state,
        canDecideStaffEstimate: userId !== s.id && mayDecide(req.user, paused),
      };
    });
  });
  app.put("/v1/skill-development/:userId/profile", signedIn, (req) => {
    const { userId } = User.parse(req.params),
      body = parseBody(AssignJobProfile, req.body);
    return run(req, true, async (tx, s) => {
      const p = await repo.person(tx, s, userId, true);
      if (p.profileId !== body.previousProfileId) throw conflict();
      if (body.profileId) {
        if (!(await tx`select id from job_profiles where id=${body.profileId} and active`)[0])
          throw notFound("profile");
        await tx`insert into job_profile_assignments(tenant_id,user_id,profile_id,assigned_by) values(${s.tenantId},${userId},${body.profileId},${s.id})
          on conflict(user_id) do update set profile_id=excluded.profile_id,assigned_by=excluded.assigned_by,assigned_at=now()`;
      } else await tx`delete from job_profile_assignments where user_id=${userId}`;
      await audit(tx, {
        tenantId: s.tenantId,
        actorId: s.id,
        action: "job_profile.assigned",
        target: "user:" + userId,
        details: { profileId: body.profileId },
      });
      return { ok: true };
    });
  });
}

/** Skill assessments: recording one and withdrawing one. */
function registerAssessmentRoutes(app: FastifyInstance, { run, signedIn }: JobProfileRouteContext) {
  app.post("/v1/skill-development/:userId/assessments", signedIn, async (req, reply) => {
    const { userId } = User.parse(req.params),
      body = parseBody(RecordSkillAssessment, req.body);
    const result = await run(req, true, async (tx, s) => {
      if (userId === s.id)
        throw new HttpError(403, "skill_self_assessment", "A professional assessment requires another reviewer.");
      const p = await repo.person(tx, s, userId, true);
      const target = (
        await tx`select t.skill_id from job_profile_targets t join job_profiles p on p.id=t.profile_id
        where p.id=${p.profileId} and p.active and t.skill_id=${body.skillId}`
      )[0];
      if (!target) throw notFound("target");
      if (body.validUntil && body.validUntil < new Date().toISOString().slice(0, 10))
        throw new HttpError(400, "skill_assessment_expired", "Choose today or a future expiry date.");
      const [last] = await tx<
        { id: string }[]
      >`select id from skill_assessments where user_id=${userId} and skill_id=${body.skillId} order by seq desc limit 1`;
      if ((last?.id ?? null) !== body.previousId) throw conflict();
      const [assessment] = await tx<
        { id: string }[]
      >`insert into skill_assessments(tenant_id,user_id,skill_id,level,reason,assessor_id,valid_until)
        values(${s.tenantId},${userId},${body.skillId},${body.level},${body.reason},${s.id},${body.validUntil}) returning id`;
      await audit(tx, {
        tenantId: s.tenantId,
        actorId: s.id,
        action: "skill.assessed",
        target: "user:" + userId,
        details: { assessmentId: assessment!.id, skillId: body.skillId },
      });
      return { id: assessment!.id };
    });
    return reply.code(201).send(result);
  });
  app.post("/v1/skill-development/:userId/assessments/:id/withdraw", signedIn, (req) => {
    const { userId, id } = User.extend(Id.shape).parse(req.params),
      body = parseBody(WithdrawSkillAssessment, req.body);
    return run(req, true, async (tx, s) => {
      if (userId === s.id)
        throw new HttpError(403, "skill_self_assessment", "A professional assessment requires another reviewer.");
      await repo.person(tx, s, userId, true);
      const [a] = await tx<
        { withdrawnAt: Date | null }[]
      >`select withdrawn_at from skill_assessments where id=${id} and user_id=${userId}`;
      if (!a) throw notFound("assessment");
      if (!a.withdrawnAt) {
        await tx`update skill_assessments set withdrawn_at=now(),withdrawn_by=${s.id},withdrawal_reason=${body.reason} where id=${id}`;
        await audit(tx, {
          tenantId: s.tenantId,
          actorId: s.id,
          action: "skill.assessment_withdrawn",
          target: "user:" + userId,
          details: { assessmentId: id },
        });
      }
      return { ok: true };
    });
  });
}
