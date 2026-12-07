/**
 * The integration API's onboarding routes for n8n, Zapier and Make. The class and required-training routes stay here
 * because they call the classes' and teams' route functions; the other topics are parts in onboarding/.
 */
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import {
  IntegrationClass,
  IntegrationClassCourse,
  IntegrationClassCourseRequest,
  IntegrationClassCreate,
  IntegrationClassMember,
  IntegrationClassMemberRequest,
  IntegrationPage,
  IntegrationRequirement,
  IntegrationRequirementCreate,
  IntegrationRequirementQuery,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { addClassMembers, assignToClass, createClass } from "../classes/routes.js";
import { addRequirement, endRequirement } from "../teams/routes.js";
import type { Mailer } from "../../mail/mailer.js";
import { integrationActor, withIntegrationTenant as withTenant, actorAudit, type AuthDeps } from "./auth.js";
import { documented } from "./openapi.js";
import { requireOpenCourse } from "../catalog/lifecycle.js";
import { registerLive } from "./onboarding/live.js";
import { registerMentoring } from "./onboarding/mentoring.js";
import { registerPeople } from "./onboarding/people.js";
import { registerProgrammes } from "./onboarding/programmes.js";
import {
  Id,
  Ok,
  PersonParams,
  acting,
  after,
  iso,
  onboardingContext,
  page,
  person,
  secured,
  type OnboardingContext,
} from "./onboarding/shared.js";

/** A class with its learner and teacher counts, or a 404. */
async function classView(tx: Tx, id: string) {
  const [row] = await tx`
    select c.id, c.name, c.description, c.access, c.course_id, c.created_at,
      (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'learner') as learners,
      (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'teacher') as teachers
    from classes c where c.id = ${id}`;
  if (!row) throw notFound("class");
  return IntegrationClass.parse({ ...row, createdAt: iso(row.createdAt as Date) });
}

/** A required training's row as the API shows it. */
const requirementView = (r: Record<string, unknown>) =>
  IntegrationRequirement.parse({ ...r, createdAt: iso(r.createdAt as Date) });

/**
 * What an onboarding flow in n8n, Zapier or Make needs besides people and enrolments:
 * invitations, deactivation, classes, programmes, required trainings, live sessions and mentoring.
 * Every change goes through the services the portal uses, with its checks and its audit log.
 */
export async function integrationOnboardingRoutes(
  app: FastifyInstance,
  deps: AuthDeps & { mailer: Mailer; redis: Redis },
) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });
  const ctx = onboardingContext(deps);

  // ── People: invitation and deactivation ──
  registerPeople(app, ctx);

  // ── Classes ──
  registerClassList(app, ctx);
  registerClassMembers(app, ctx);
  registerClassCourses(app, ctx);

  // ── Programmes: read here, assigned through enrollments or a class ──
  registerProgrammes(app, ctx);

  // ── Required trainings ──
  registerRequirements(app, ctx);

  // ── Live sessions ──
  registerLive(app, ctx);

  // ── Mentoring ──
  registerMentoring(app, ctx);
}

/** Reading the organisation's classes page by page, and creating a class without a course. */
function registerClassList(app: FastifyInstance, { deps }: OnboardingContext) {
  app.get(
    "/v1/integration-api/classes",
    documented("Read classes", {
      query: IntegrationPage,
      response: z.object({ items: z.array(IntegrationClass), next: z.uuid().nullable() }),
      security: secured("classes:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "classes:read");
      if (!actor) return;
      const q = IntegrationPage.parse(req.query);
      return withTenant(deps.sql, actor, async (tx) => {
        const ids = await tx<
          { id: string }[]
        >`select id from classes where (${after(q.after)}::uuid is null or id > ${after(q.after)}::uuid) order by id limit ${q.limit + 1}`;
        return page(await Promise.all(ids.map((r) => classView(tx, r.id))), q.limit);
      });
    },
  );

  app.post(
    "/v1/integration-api/classes",
    documented("Create a class", {
      body: IntegrationClassCreate,
      response: IntegrationClass,
      status: 201,
      security: secured("classes:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "classes:write");
      if (!actor) return;
      const body = parseBody(IntegrationClassCreate, req.body);
      const view = await withTenant(deps.sql, actor, async (tx) => {
        const c = await createClass(tx, acting(actor), { ...body, courseId: null });
        return classView(tx, c.id);
      });
      return reply.code(201).send(view);
    },
  );
}

/** Putting a person in a class as learner or teacher, and taking them out again. */
function registerClassMembers(app: FastifyInstance, { deps }: OnboardingContext) {
  app.put(
    "/v1/integration-api/classes/:id/members/:personId",
    documented("Put a person in a class as learner or teacher", {
      body: IntegrationClassMemberRequest,
      response: IntegrationClassMember,
      security: secured("classes:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "classes:write");
      if (!actor) return;
      const { id, personId } = PersonParams.parse(req.params);
      const { role } = parseBody(IntegrationClassMemberRequest, req.body ?? {});
      return withTenant(deps.sql, actor, async (tx) => {
        const p = await person(tx, personId);
        // A class's teacher sees its learners' progress: only people who teach in the organisation.
        if (role === "teacher" && !p.roles.includes("trainer"))
          throw new HttpError(409, "not_a_trainer", "only trainers teach a class");
        const [before] = await tx<
          { role: string }[]
        >`select role from class_members where class_id = ${id} and user_id = ${personId}`;
        if (before?.role === role) return { classId: id, personId, role, changed: false };
        await addClassMembers(tx, acting(actor), id, [personId], role);
        return { classId: id, personId, role, changed: true };
      });
    },
  );

  app.delete(
    "/v1/integration-api/classes/:id/members/:personId",
    documented("Take a person out of a class", {
      response: IntegrationClassMember,
      security: secured("classes:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "classes:write");
      if (!actor) return;
      const { id, personId } = PersonParams.parse(req.params);
      return withTenant(deps.sql, actor, async (tx) => {
        await classView(tx, id);
        const [removed] =
          await tx`delete from class_members where class_id = ${id} and user_id = ${personId} returning 1`;
        if (removed)
          await audit(tx, {
            ...actorAudit(actor),
            action: "class.member_removed",
            target: `class:${id}`,
            details: { ...actorAudit(actor).details, userId: personId },
          });
        return { classId: id, personId, role: null, changed: !!removed };
      });
    },
  );
}

/** Assigning a course or programme to a class, with an optional due date. */
function registerClassCourses(app: FastifyInstance, { deps }: OnboardingContext) {
  app.post(
    "/v1/integration-api/classes/:id/courses",
    documented("Assign a course or programme to a class, with a due date", {
      body: IntegrationClassCourseRequest,
      response: IntegrationClassCourse,
      security: secured("enrollments:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "enrollments:write");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      const body = parseBody(IntegrationClassCourseRequest, req.body);
      const result = await withTenant(deps.sql, actor, async (tx) => {
        await requireOpenCourse(tx, body.courseId);
        const dueAt = body.dueAt ? new Date(body.dueAt) : null;
        const created = await assignToClass(tx, acting(actor), body.courseId, id, dueAt);
        await audit(tx, {
          ...actorAudit(actor),
          action: "course.assigned",
          target: `course:${body.courseId}`,
          details: { ...actorAudit(actor).details, classId: id, people: 0, dueAt: body.dueAt ?? null },
        });
        return { classId: id, courseId: body.courseId, dueAt: iso(dueAt), created };
      });
      return reply.code(result.created ? 201 : 200).send(result);
    },
  );
}

/** Reading, adding and ending the required and recommended trainings of teams. */
function registerRequirements(app: FastifyInstance, { deps }: OnboardingContext) {
  app.get(
    "/v1/integration-api/requirements",
    documented("Read required and recommended trainings of teams", {
      query: IntegrationRequirementQuery,
      response: z.object({ items: z.array(IntegrationRequirement), next: z.uuid().nullable() }),
      security: secured("requirements:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "requirements:read");
      if (!actor) return;
      const q = IntegrationRequirementQuery.parse(req.query);
      return withTenant(deps.sql, actor, async (tx) => {
        const rows = await tx`
        select id, team_id, course_id, kind, due_days, recur_months, renew_days, created_at from training_requirements
        where archived_at is null and (${q.teamId ?? null}::uuid is null or team_id = ${q.teamId ?? null}::uuid)
          and (${after(q.after)}::uuid is null or id > ${after(q.after)}::uuid) order by id limit ${q.limit + 1}`;
        return page(rows.map(requirementView), q.limit);
      });
    },
  );

  app.post(
    "/v1/integration-api/requirements",
    documented("Give a team a required or recommended training", {
      body: IntegrationRequirementCreate,
      response: IntegrationRequirement,
      status: 201,
      security: secured("requirements:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "requirements:write");
      if (!actor) return;
      const { teamId, ...body } = parseBody(IntegrationRequirementCreate, req.body);
      const view = await withTenant(deps.sql, actor, async (tx) => {
        const [team] = await tx`select 1 from teams where id = ${teamId}`;
        if (!team) throw notFound("team");
        const id = await addRequirement(tx, acting(actor), teamId, body);
        const [row] =
          await tx`select id, team_id, course_id, kind, due_days, recur_months, renew_days, created_at from training_requirements where id = ${id}`;
        return requirementView(row!);
      });
      return reply.code(201).send(view);
    },
  );

  app.delete(
    "/v1/integration-api/requirements/:id",
    documented("End a required training: open rounds drop, records stay", {
      response: Ok,
      security: secured("requirements:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "requirements:write");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      await withTenant(deps.sql, actor, async (tx) => {
        const [q] = await tx<
          { teamId: string }[]
        >`select team_id from training_requirements where id = ${id} and archived_at is null`;
        if (!q) throw notFound("requirement");
        await endRequirement(tx, acting(actor), q.teamId, id);
      });
      return { ok: true };
    },
  );
}
