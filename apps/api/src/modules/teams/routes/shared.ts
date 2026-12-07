/**
 * What the team route parts share: the context built once per registration, a team's summary and detail as the
 * routes answer them, and the check that someone may change the roles of a team's members.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Role, TeamDetail, TeamSummary, TrainingRequirementView } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { mayChangeRoles, rolesNotYours, type Claims, type requirePermission } from "../../../auth/plugin.js";
import type { DirectoryDeps } from "../directory.js";
import { storedDirectoryMessage } from "../directory-failure.js";

/** The `:id` of a team in a route's path. */
export const IdParams = z.object({ id: z.uuid() });

interface TeamRow {
  id: string;
  name: string;
  description: string;
  source: TeamSummary["source"];
  grantsRole: Role | null;
  connectionId: string | null;
  externalId: string | null;
  syncedAt: Date | null;
  syncError: string | null;
  createdAt: Date;
  members: number;
  requirements: number;
}

/** A team as the list shows it. */
export const toSummary = (t: TeamRow): TeamSummary => ({
  id: t.id,
  name: t.name,
  description: t.description,
  source: t.source,
  grantsRole: t.grantsRole,
  members: t.members,
  requirements: t.requirements,
  connectionId: t.connectionId,
  externalId: t.externalId,
  syncedAt: t.syncedAt?.toISOString() ?? null,
  syncError: storedDirectoryMessage(t.syncError),
  createdAt: t.createdAt.toISOString(),
});

/** The organisation's teams with their counts of members and open requirements, or the one with `id`. */
export async function teams(tx: Tx, id?: string): Promise<TeamRow[]> {
  return tx<TeamRow[]>`
    select t.*,
      (select count(*)::int from team_members m where m.team_id = t.id) as members,
      (select count(*)::int from training_requirements q where q.team_id = t.id and q.archived_at is null) as requirements
    from teams t ${id ? tx`where t.id = ${id}` : tx``}
    order by t.name
  `;
}

/** A team with its people and its open requirements; a missing team is a 404. */
export async function detail(tx: Tx, id: string): Promise<TeamDetail> {
  const [t] = await teams(tx, id);
  if (!t) throw notFound("team");
  const members = await tx<{ userId: string; name: string; email: string; source: "manual" | "sync"; addedAt: Date }[]>`
    select m.user_id, u.name, u.email, m.source, m.added_at from team_members m join users u on u.id = m.user_id
    where m.team_id = ${id} and u.erased_at is null order by u.name
  `;
  const requirements = await tx<
    {
      id: string;
      courseId: string;
      title: string;
      kind: "mandatory" | "optional";
      dueDays: number;
      recurMonths: number | null;
      renewDays: number;
      createdAt: Date;
    }[]
  >`
    select q.id, q.course_id, c.title, q.kind, q.due_days, q.recur_months, q.renew_days, q.created_at
    from training_requirements q join courses c on c.id = q.course_id
    where q.team_id = ${id} and q.archived_at is null order by q.kind, c.title
  `;
  return {
    ...toSummary(t),
    people: members.map((m) => ({ ...m, addedAt: m.addedAt.toISOString() })),
    trainings: requirements.map((q): TrainingRequirementView => ({
      id: q.id,
      course: { id: q.courseId, title: q.title },
      kind: q.kind,
      dueDays: q.dueDays,
      recurMonths: q.recurMonths,
      renewDays: q.renewDays,
      createdAt: q.createdAt.toISOString(),
    })),
  };
}

/** Route options: signed in, then one of the permissions. */
export interface PermissionGuard {
  preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>];
}

/** Route options: signed in. */
export interface SignedInGuard {
  preHandler: [FastifyInstance["authenticate"]];
}

/** The services, the route options per audience and the sign-out of people whose roles changed. */
export interface TeamContext {
  deps: DirectoryDeps;
  sql: Sql;
  admins: PermissionGuard;
  readers: PermissionGuard;
  hr: PermissionGuard;
  authed: SignedInGuard;
  signOut: (userIds: string[]) => Promise<void>;
}

/**
 * A team that gives a role changes its members' roles: only someone who may change their roles
 * adds or removes them, and a global administrator alone touches people with the roles global
 * administrator, accounting or HR, as everywhere else (ADR 0135).
 */
export async function assertMayChangeRolesOf(tx: Tx, user: Claims, userIds: readonly string[]) {
  if (!userIds.length) return;
  const people = await tx<{ roles: Role[] }[]>`select roles from users where id in ${tx(userIds)}`;
  if (people.some((p) => !mayChangeRoles(user, p.roles, p.roles))) throw rolesNotYours();
}
