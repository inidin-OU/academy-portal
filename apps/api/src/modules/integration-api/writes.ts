/** The integration API's writing half: people, enrolments and members of teams kept by hand. */
import { reserveInvites } from "../../auth/invite-quota.js";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import {
  IntegrationEnrollment,
  IntegrationEnrollmentRequest,
  IntegrationPerson,
  IntegrationPersonResult,
  IntegrationPersonUpsert,
  IntegrationTeamMember,
  dutyRoles,
  type Role,
  type UpdateEmploymentRequest,
} from "@academy/contracts";
import { isUniqueViolation, type Tx } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import { appendEvent } from "../../events/outbox.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { sendLink } from "../../auth/invitations.js";
import { refuseWithoutAccess } from "../../knowledge/course-access.js";
import { updateEmployment } from "../teams/management.js";
import { reconcile } from "../teams/records.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Mailer } from "../../mail/mailer.js";
import {
  integrationActor,
  withIntegrationTenant as withTenant,
  actorAudit,
  type AuthDeps,
  type IntegrationActor,
} from "./auth.js";
import { documented } from "./openapi.js";
import { requireOpenCourse } from "../catalog/lifecycle.js";

const secured = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];
const MemberParams = z.object({ id: z.uuid(), personId: z.uuid() });

/** The audit entry names the machine client, as the read API does. */
function audited(actor: IntegrationActor, action: string, target: string, details: Record<string, unknown>) {
  const base = actorAudit(actor);
  return { ...base, action, target, details: { ...base.details, ...details } };
}

/** The columns of a person as the integration API shows them. */
export const PERSON_COLUMNS =
  "id, name, email, case when suspended_at is null then 'active' else 'inactive' end as status, department, manager_id, employee_number, joined_at";
/** A person's row as the integration API's person, with the joining day as text. */
export const toPerson = (row: Record<string, unknown>) =>
  IntegrationPerson.parse({
    ...row,
    joinedAt: row.joinedAt instanceof Date ? row.joinedAt.toISOString() : (row.joinedAt ?? null),
  });

/** One person as the integration API shows them. */
export async function personView(tx: Tx, id: string) {
  const [row] = await tx`select ${tx.unsafe(PERSON_COLUMNS)} from users where id = ${id}`;
  return toPerson(row!);
}

async function member(tx: Tx, id: string) {
  const [p] = await tx`select id from users where id = ${id} and erased_at is null and not external`;
  if (!p) throw notFound("person");
}

/**
 * Only teams kept by hand: a synced team's members come from the directory, and a team that
 * grants a role would let an automation hand out rights (ADR 0067).
 */
async function manualTeam(tx: Tx, id: string) {
  const [t] = await tx<
    { source: string; grantsRole: string | null }[]
  >`select source, grants_role from teams where id = ${id} for update`;
  if (!t) throw notFound("team");
  if (t.source !== "manual") throw new HttpError(409, "team_synced", "this team's members come from the directory");
  if (t.grantsRole)
    throw new HttpError(409, "team_grants_role", "members of this team receive a role; change them in the academy");
}

/** The writing half of the integration API, for automations such as the n8n node (ADR 0067). */
export async function integrationWriteRoutes(app: FastifyInstance, deps: WriteDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });
  registerPeopleWrites(app, deps);
  registerEnrollmentWrites(app, deps);
  registerTeamWrites(app, deps);
}

type WriteDeps = AuthDeps & { directory: CellDirectory; identities: IdentityDirectory; mailer: Mailer };

/** A person's upsert as the automation sends it, without the invitation switch. */
interface PersonUpsert {
  email: string;
  name: string | undefined;
  managerEmail: string | null | undefined;
  fields: UpdateEmploymentRequest;
}

/** Finds the person by email or creates them as a learner, then changes their employment fields. */
async function upsertPerson(
  tx: Tx,
  actor: IntegrationActor,
  { email, name, managerEmail, fields }: PersonUpsert,
): Promise<{ id: string; created: boolean }> {
  const change: UpdateEmploymentRequest = { ...fields };
  if (managerEmail !== undefined && change.managerId === undefined) {
    const [m] =
      managerEmail === null
        ? [{ id: null }]
        : await tx<{ id: string }[]>`
            select id from users where lower(email) = ${managerEmail.toLowerCase()} and erased_at is null and not external and suspended_at is null`;
    if (!m) throw new HttpError(400, "invalid_manager", "choose an active person in this organisation");
    change.managerId = m.id;
  }
  const [found] = await tx<
    { id: string; external: boolean; roles: Role[] }[]
  >`select id, external, roles from users where lower(email) = ${email} and erased_at is null`;
  if (found?.external)
    throw new HttpError(
      409,
      "person_external",
      "this address belongs to an external learner, not to a member of the organisation",
    );
  // People with administrative duties are changed in the academy, never by an automation.
  if (found && Object.keys(change).length && found.roles.some((r) => dutyRoles.includes(r))) {
    throw new HttpError(409, "person_is_admin", "people with administrative roles are changed in the academy");
  }
  let id = found?.id;
  if (!id) {
    if (!name) throw new HttpError(400, "validation_failed", "name: needed to create a person");
    // As an administrator's invitation, always as a learner: roles are given in the academy.
    const [u] = await tx<{ id: string }[]>`insert into users (tenant_id, email, name, roles, account_id)
            values (${actor.tenantId}, ${email}, ${name}, '{student}', link_org_account(${actor.tenantId}, ${email}, ${name}, ${null}::text)) returning id`;
    id = u!.id;
    await appendEvent(tx, actor.tenantId, "user.created", { userId: id, email, roles: ["student"] }, `users/${id}`);
    await audit(tx, audited(actor, "user.provisioned", `user:${id}`, { via: "integration_api", roles: ["student"] }));
  }
  // Fields the HR system leads are refused when they differ, as for a change by hand.
  if (Object.keys(change).length)
    await updateEmployment(
      tx,
      { tenantId: actor.tenantId, actorId: actor.userId ?? null, userId: id },
      change,
      "manual",
    );
  return { id, created: !found };
}

/** A new person's place in the directory and, when asked, their invitation: sent, failed or none. */
async function inviteCreated(
  deps: WriteDeps,
  actor: IntegrationActor,
  email: string,
  id: string,
  invite: boolean | undefined,
): Promise<"sent" | "failed" | null> {
  let invitation: "sent" | "failed" | null = null;
  await deps.identities.add(email, {
    tenantId: actor.tenantId,
    userId: id,
    cellId: deps.directory.self.id,
  });
  // A new organisation past its daily invitations: the person is there, the invitation can follow (POST …/invitation).
  if (
    invite &&
    !(await reserveInvites(deps, actor.tenantId, 1).then(
      () => true,
      (err: unknown) => {
        if (err instanceof HttpError && err.code === "invite_quota") return false;
        throw err;
      },
    ))
  )
    invitation = "failed";
  else if (invite)
    invitation = (await sendLink({ sql: deps.sql, mailer: deps.mailer, config: deps.config }, "invite", {
      tenantId: actor.tenantId,
      userId: id,
    }))
      ? "sent"
      : "failed";
  return invitation;
}

/** Create a person or change their employment fields, found by email. */
function registerPeopleWrites(app: FastifyInstance, deps: WriteDeps) {
  app.put(
    "/v1/integration-api/people",
    documented("Create a person (as a learner) or change their employment fields, found by email", {
      body: IntegrationPersonUpsert,
      response: IntegrationPersonResult,
      security: secured("people:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "people:write");
      if (!actor) return;
      const { email: given, name, invite, managerEmail, ...fields } = parseBody(IntegrationPersonUpsert, req.body);
      const email = given.toLowerCase();
      let outcome: { id: string; created: boolean };
      try {
        outcome = await withTenant(deps.sql, actor, (tx) =>
          upsertPerson(tx, actor, { email, name, managerEmail, fields }),
        );
      } catch (err) {
        if (isUniqueViolation(err))
          throw new HttpError(409, "user_exists", "a person with that email was added at the same time; try again");
        throw err;
      }
      let invitation: "sent" | "failed" | null = null;
      if (outcome.created) invitation = await inviteCreated(deps, actor, email, outcome.id, invite);
      const person = await withTenant(deps.sql, actor, (tx) => personView(tx, outcome.id));
      return reply.code(outcome.created ? 201 : 200).send({ person, created: outcome.created, invitation });
    },
  );
}

/** Enrol a person in a course, as an assignment. */
function registerEnrollmentWrites(app: FastifyInstance, deps: WriteDeps) {
  app.post(
    "/v1/integration-api/enrollments",
    documented("Enrol a person in a course (as an assignment)", {
      body: IntegrationEnrollmentRequest,
      response: IntegrationEnrollment,
      security: secured("enrollments:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "enrollments:write");
      if (!actor) return;
      const body = parseBody(IntegrationEnrollmentRequest, req.body);
      const result = await withTenant(deps.sql, actor, async (tx) => {
        await requireOpenCourse(tx, body.courseId);
        await member(tx, body.personId);
        // Only for people who may read the course's sources (ADR 0020).
        await refuseWithoutAccess(tx, body.courseId, [body.personId]);
        const keepDue = body.dueAt === undefined;
        const [row] = await tx<{ status: "active" | "revoked"; dueAt: Date | null; created: boolean }[]>`
        insert into course_enrollments (tenant_id, course_id, user_id, source, due_at)
        values (${actor.tenantId}, ${body.courseId}, ${body.personId}, 'assigned', ${body.dueAt ? new Date(body.dueAt) : null})
        on conflict (course_id, user_id) do update set status = 'active',
          due_at = case when ${keepDue} then course_enrollments.due_at else excluded.due_at end, due_on = case when ${keepDue} then course_enrollments.due_on end
        returning status, due_at, (xmax = 0) as created`;
        await audit(
          tx,
          audited(actor, "course.assigned", `course:${body.courseId}`, {
            people: 1,
            personId: body.personId,
            dueAt: body.dueAt ?? null,
          }),
        );
        return {
          personId: body.personId,
          courseId: body.courseId,
          status: row!.status,
          dueAt: row!.dueAt?.toISOString() ?? null,
          created: row!.created,
        };
      });
      return reply.code(result.created ? 201 : 200).send(result);
    },
  );
}

/** Add or remove a person in a team kept by hand. */
function registerTeamWrites(app: FastifyInstance, deps: WriteDeps) {
  app.put(
    "/v1/integration-api/teams/:id/members/:personId",
    documented("Add a person to a team kept by hand", {
      response: IntegrationTeamMember,
      security: secured("teams:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "teams:write");
      if (!actor) return;
      const { id, personId } = MemberParams.parse(req.params);
      return withTenant(deps.sql, actor, async (tx) => {
        await manualTeam(tx, id);
        await member(tx, personId);
        const [added] =
          await tx`insert into team_members (tenant_id, team_id, user_id) values (${actor.tenantId}, ${id}, ${personId})
        on conflict do nothing returning user_id`;
        if (added) {
          await audit(tx, audited(actor, "team.member_added", `team:${id}`, { userId: personId }));
          await reconcile(tx, actor.tenantId, { teamId: id });
        }
        return { teamId: id, personId, changed: !!added };
      });
    },
  );

  app.delete(
    "/v1/integration-api/teams/:id/members/:personId",
    documented("Remove a person from a team kept by hand", {
      response: IntegrationTeamMember,
      security: secured("teams:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "teams:write");
      if (!actor) return;
      const { id, personId } = MemberParams.parse(req.params);
      return withTenant(deps.sql, actor, async (tx) => {
        await manualTeam(tx, id);
        const [removed] =
          await tx`delete from team_members where team_id = ${id} and user_id = ${personId} returning user_id`;
        if (removed) {
          await reconcile(tx, actor.tenantId, { userId: personId });
          await audit(tx, audited(actor, "team.member_removed", `team:${id}`, { userId: personId }));
        }
        return { teamId: id, personId, changed: !!removed };
      });
    },
  );
}
