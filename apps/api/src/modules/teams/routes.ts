/**
 * Teams and the trainings they require (Admin → Teams): administrators group people and optionally
 * give the team's members a role; HR requires courses of them, mandatory or optional, once or
 * recurring. Every change brings the people's training rounds in line (records.ts). A team's
 * history stays: a team with training records can't be deleted, only emptied.
 * The routes are registered in parts on one app (routes/), sharing one context built per registration.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CreateRequirementRequest, UpdateRequirementRequest, type MyTraining } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { refuseWithoutAccess } from "../../knowledge/course-access.js";
import { requirePermission, revokeTokens } from "../../auth/plugin.js";
import { audit, auditBy, type Acting } from "../../compliance/audit.js";
import { myTrainings, reconcile } from "./records.js";
import type { DirectoryDeps } from "./directory.js";
import { requireOpenCourse } from "../catalog/lifecycle.js";
import { detail, IdParams, type PermissionGuard, type SignedInGuard, type TeamContext } from "./routes/shared.js";
import { registerTeamChanges, registerTeamListCreateRead } from "./routes/teams.js";
import { registerDirectoryGroups } from "./routes/directory-groups.js";
import { registerMembers } from "./routes/members.js";
import { isForeignKeyViolation } from "../../db/pg-errors.js";

const RequirementParams = z.object({ id: z.uuid(), requirementId: z.uuid() });

/** Gives a team a required or recommended training and opens its members' rounds; returns its id. */
export async function addRequirement(
  tx: Tx,
  by: Acting,
  teamId: string,
  body: CreateRequirementRequest,
): Promise<string> {
  const settings = CreateRequirementRequest.parse(body);
  try {
    await requireOpenCourse(tx, settings.courseId);
    // Only for a team whose members may all read the course's sources (ADR 0020).
    const members = await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${teamId}`;
    await refuseWithoutAccess(
      tx,
      settings.courseId,
      members.map((m) => m.userId),
    );
    const [q] = await tx<{ id: string }[]>`
      insert into training_requirements (tenant_id, team_id, course_id, kind, due_days, recur_months, renew_days, created_by)
      values (${by.tenantId}, ${teamId}, ${settings.courseId}, ${settings.kind}, ${settings.dueDays}, ${settings.recurMonths}, ${settings.renewDays}, ${by.userId})
      returning id
    `;
    await audit(
      tx,
      auditBy(by, "training.required", `team:${teamId}`, {
        requirementId: q!.id,
        courseId: settings.courseId,
        kind: settings.kind,
      }),
    );
    await reconcile(tx, by.tenantId, { requirementId: q!.id });
    return q!.id;
  } catch (err) {
    if (isForeignKeyViolation(err)) throw notFound("team");
    if (isUniqueViolation(err)) throw new HttpError(409, "requirement_exists", "this team already has this course");
    throw err;
  }
}

/** Ends a requirement: open rounds are dropped, the records stay. */
export async function endRequirement(tx: Tx, by: Acting, teamId: string, requirementId: string): Promise<void> {
  const [q] =
    await tx`update training_requirements set archived_at = now() where id = ${requirementId} and team_id = ${teamId} and archived_at is null returning id`;
  if (!q) throw notFound("requirement");
  await reconcile(tx, by.tenantId, { teamId });
  await audit(tx, auditBy(by, "training.removed", `team:${teamId}`, { requirementId }));
}

/** Requiring a training of a team, changing it and ending it. */
function registerRequirements(app: FastifyInstance, { sql, hr }: TeamContext) {
  app.post("/v1/teams/:id/requirements", hr, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateRequirementRequest, req.body);
    const user = req.user;
    const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await addRequirement(tx, { tenantId: user.tid, userId: user.sub }, id, body);
      return detail(tx, id);
    });
    return reply.status(201).send({ team });
  });

  app.patch("/v1/teams/:id/requirements/:requirementId", hr, async (req) => {
    const { id, requirementId } = RequirementParams.parse(req.params);
    const body = parseBody(UpdateRequirementRequest, req.body);
    const user = req.user;
    const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [q] = await tx`
        update training_requirements set
          kind = coalesce(${body.kind ?? null}, kind), due_days = coalesce(${body.dueDays ?? null}::int, due_days),
          recur_months = ${body.recurMonths !== undefined ? tx`${body.recurMonths}::int` : tx`recur_months`},
          renew_days = coalesce(${body.renewDays ?? null}::int, renew_days)
        where id = ${requirementId} and team_id = ${id} and archived_at is null returning id
      `;
      if (!q) throw notFound("requirement");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "training.changed",
        target: `team:${id}`,
        details: { requirementId, fields: Object.keys(body) },
      });
      await reconcile(tx, user.tid, { requirementId });
      return detail(tx, id);
    });
    return { team };
  });

  /** Ends a requirement: open rounds are dropped, the records stay. */
  app.delete("/v1/teams/:id/requirements/:requirementId", hr, async (req) => {
    const { id, requirementId } = RequirementParams.parse(req.params);
    const user = req.user;
    const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await endRequirement(tx, { tenantId: user.tid, userId: user.sub }, id, requirementId);
      return detail(tx, id);
    });
    return { team };
  });
}

/** The signed-in person's own trainings, brought in line with their teams first. */
function registerOwnTrainings(app: FastifyInstance, { sql, authed }: TeamContext) {
  app.get("/v1/me/trainings", authed, async (req): Promise<{ trainings: MyTraining[] }> => {
    const user = req.user;
    return {
      trainings: await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
        await reconcile(tx, user.tid, { userId: user.sub });
        return myTrainings(tx, user.sub);
      }),
    };
  });
}

/** Registers the team routes on `app`, in this order, with one context built per registration. */
export async function teamRoutes(app: FastifyInstance, deps: DirectoryDeps) {
  const { sql, redis } = deps;
  const admins: PermissionGuard = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  // HR sees the teams and sets the trainings they require (Personalentwicklung, ADR 0135); administrators run the
  // teams.
  const readers: PermissionGuard = { preHandler: [app.authenticate, requirePermission("manageOrg", "manageHr")] };
  const hr: PermissionGuard = { preHandler: [app.authenticate, requirePermission("manageHr")] };
  const authed: SignedInGuard = { preHandler: [app.authenticate] };
  /** People whose roles changed sign in again with the new ones. */
  const signOut = async (userIds: string[]) => {
    for (const id of userIds) await revokeTokens(redis, id);
  };
  const ctx: TeamContext = { deps, sql, admins, readers, hr, authed, signOut };

  registerTeamListCreateRead(app, ctx);
  registerTeamChanges(app, ctx);

  // ── Microsoft Entra groups ──────────────────────────────────────────────
  registerDirectoryGroups(app, ctx);

  // ── Members ─────────────────────────────────────────────────────────────
  registerMembers(app, ctx);

  // ── Required trainings ──────────────────────────────────────────────────
  registerRequirements(app, ctx);

  // ── The person's own trainings ──────────────────────────────────────────
  registerOwnTrainings(app, ctx);
}
