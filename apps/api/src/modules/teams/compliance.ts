import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type {
  ComplianceCounts,
  CompliancePerson,
  ComplianceRequirement,
  ComplianceRequirementDetail,
  MyTraining,
  TrainingKind,
} from "@academy/contracts";
import { compliancePermissions } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { myTrainings, reconcile, stateOf } from "./records.js";
import { memberZoneSql } from "../../time/deadlines.js";

const IdParams = z.object({ id: z.uuid() });
const UserParams = z.object({ userId: z.uuid() });

interface RequirementRow {
  id: string;
  teamId: string;
  teamName: string;
  courseId: string;
  courseTitle: string;
  kind: TrainingKind;
  dueDays: number;
  recurMonths: number | null;
}

interface CurrentRow {
  requirementId: string;
  userId: string;
  name: string;
  email: string;
  timeZone: string;
  rounds: {
    status: string;
    dueAt: string;
    completedAt: string | null;
    score: number | null;
    passed: boolean | null;
    validUntil: string | null;
  }[];
}

/** Org administrators see every requirement; trainers those for courses they made. */
const mineOnly = (tx: Tx, user: Claims) => (can(user, "manageHr") ? tx`` : tx`and c.created_by = ${user.sub}`);

async function requirements(tx: Tx, user: Claims, id?: string): Promise<RequirementRow[]> {
  return tx<RequirementRow[]>`
    select q.id, t.id as team_id, t.name as team_name, c.id as course_id, c.title as course_title, q.kind, q.due_days, q.recur_months
    from training_requirements q join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    where q.archived_at is null ${id ? tx`and q.id = ${id}` : tx``} ${mineOnly(tx, user)}
    order by t.name, q.kind, c.title
  `;
}

/** Every member of the requirements' teams with their rounds (newest first). */
async function members(tx: Tx, ids: string[]): Promise<CurrentRow[]> {
  if (!ids.length) return [];
  return tx<CurrentRow[]>`
    select q.id as requirement_id, u.id as user_id, u.name, u.email, ${memberZoneSql(tx, tx`u.id`)} as time_zone,
      coalesce((select json_agg(json_build_object('status', r.status, 'dueAt', r.due_at, 'completedAt', r.completed_at, 'score', r.score,
                  'passed', r.passed, 'validUntil', r.valid_until) order by coalesce(r.completed_at, r.opened_at) desc, r.id)
                from training_records r where r.requirement_id = q.id and r.user_id = u.id and r.status <> 'dropped'), '[]') as rounds
    from training_requirements q join team_members m on m.team_id = q.team_id join users u on u.id = m.user_id and u.erased_at is null
    where q.id in ${tx(ids)}
    order by u.name
  `;
}

/** Timestamps from json_agg come in Postgres' format. */
const iso = (s: string | null | undefined) => (s ? new Date(s).toISOString() : null);

function person(kind: TrainingKind, m: CurrentRow): CompliancePerson {
  const open = m.rounds.find((r) => r.status === "open");
  const done = m.rounds.find((r) => r.status === "completed");
  return {
    userId: m.userId,
    name: m.name,
    email: m.email,
    state: stateOf(kind, m.rounds),
    dueAt: iso(open?.dueAt),
    completedAt: iso(done?.completedAt),
    score: done?.score === null || done?.score === undefined ? null : Number(done.score),
    passed: done?.passed ?? null,
    validUntil: iso(done?.validUntil),
    timeZone: m.timeZone,
  };
}

function summary(q: RequirementRow, people: CompliancePerson[]): ComplianceRequirement {
  const counts: ComplianceCounts = { done: 0, open: 0, overdue: 0 };
  for (const p of people) counts[p.state]++;
  return {
    requirementId: q.id,
    team: { id: q.teamId, name: q.teamName },
    course: { id: q.courseId, title: q.courseTitle },
    kind: q.kind,
    dueDays: q.dueDays,
    recurMonths: q.recurMonths,
    counts,
  };
}

/**
 * Compliance (/compliance): for every required training, who has done it (green), who still has
 * time (yellow) and who is overdue (red); per person, every round with its date and result.
 * Organisation administrators see everything, trainers the requirements of their own courses.
 */
export async function trainingComplianceRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const staff = { preHandler: [app.authenticate, requirePermission(...compliancePermissions)] };

  app.get("/v1/compliance", staff, async (req): Promise<{ requirements: ComplianceRequirement[] }> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await reconcile(tx, user.tid);
      const reqs = await requirements(tx, user);
      const all = await members(
        tx,
        reqs.map((q) => q.id),
      );
      return {
        requirements: reqs.map((q) =>
          summary(
            q,
            all.filter((m) => m.requirementId === q.id).map((m) => person(q.kind, m)),
          ),
        ),
      };
    });
  });

  app.get(
    "/v1/compliance/requirements/:id",
    staff,
    async (req): Promise<{ requirement: ComplianceRequirementDetail }> => {
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      return withTenant(sql, { tenantId: user.tid }, async (tx) => {
        await reconcile(tx, user.tid, { requirementId: id });
        const [q] = await requirements(tx, user, id);
        if (!q) throw notFound("requirement");
        const people = (await members(tx, [q.id])).map((m) => person(q.kind, m));
        return { requirement: { ...summary(q, people), people } };
      });
    },
  );

  app.get(
    "/v1/compliance/people/:userId",
    staff,
    async (req): Promise<{ person: { id: string; name: string; email: string }; trainings: MyTraining[] }> => {
      const { userId } = UserParams.parse(req.params);
      const user = req.user;
      return withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [p] = await tx<
          { id: string; name: string; email: string }[]
        >`select id, name, email from users where id = ${userId} and erased_at is null`;
        if (!p) throw notFound("person");
        const visible = new Set((await requirements(tx, user)).map((q) => q.id));
        return { person: p, trainings: (await myTrainings(tx, userId)).filter((x) => visible.has(x.requirementId)) };
      });
    },
  );
}
