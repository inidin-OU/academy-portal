import {
  can,
  type Locale,
  type Role,
  type TrainingReport,
  type TrainingReportSettings,
  type TrainingReportRow,
  type TrainingReportOptions,
  type TrainingReportGroup,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { rolesInForce, type SessionScope } from "../../auth/plugin.js";
import { forbidden, HttpError } from "../../errors.js";
import { managedUserIds, managementEnabled } from "./management.js";
import { reconcile, stateOf } from "./records.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { addDays, localDay } from "../../time/calendar.js";

export interface ReportActor {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  roles: Role[];
  locale: Locale | null;
}
/** Resolve both activity and roles from the database, including when a subscription runs later. */
export async function reportActor(tx: Tx, userId: string, session?: SessionScope | null): Promise<ReportActor> {
  const [row] = await tx<ReportActor[]>`select id, tenant_id, name, email, roles, locale from users
    where id = ${userId} and not external and suspended_at is null and erased_at is null`;
  const actor = row && { ...row, roles: rolesInForce(row.roles, session) };
  if (!actor || !(can(actor, "manageHr") || can(actor, "teach") || (await managementEnabled(tx, actor.id))))
    throw forbidden();
  return actor;
}

/** Administrators see everyone; trainers what they teach (by default the courses they made); managers their people. */
export async function visibility(tx: Tx, actor: ReportActor, taught = tx`c.created_by = ${actor.id}`) {
  const managed = await managedUserIds(tx, actor.id);
  return {
    fragment: can(actor, "manageHr")
      ? tx``
      : tx`and (
    ${can(actor, "teach") ? taught : tx`false`}
    or ${managed.length ? tx`u.id in ${tx(managed)}` : tx`false`})`,
  };
}

export async function assignments(
  tx: Tx,
  actor: ReportActor,
  settings?: TrainingReportSettings,
  now = new Date(),
): Promise<TrainingReportRow[]> {
  const { fragment: visible } = await visibility(tx, actor);
  const rows = await tx<
    (Omit<TrainingReportRow, "state" | "dueAt" | "completedAt" | "validUntil"> & {
      openId: string | null;
      doneId: string | null;
      dueAt: Date | null;
      completedAt: Date | null;
      validUntil: Date | null;
    })[]
  >`
    select q.id as requirement_id, u.id as user_id, u.name, u.email, t.id as team_id, t.name as team,
      c.id as course_id, c.title as course, u.department, u.location, manager.id as manager_id, manager.name as manager,
      current.id as open_id, current.due_at, completed.id as done_id, completed.completed_at, completed.valid_until,
      ${memberZoneSql(tx, tx`u.id`)} as time_zone
    from training_requirements q join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    join team_members member on member.team_id = t.id join users u on u.id = member.user_id
    left join users manager on manager.id = u.manager_id and not manager.external and manager.erased_at is null and manager.suspended_at is null
    left join lateral (select id, due_at from training_records r where r.requirement_id = q.id and r.user_id = u.id and r.status = 'open'
      order by r.opened_at desc, r.id limit 1) current on true
    left join lateral (select id, completed_at, valid_until from training_records r where r.requirement_id = q.id and r.user_id = u.id and r.status = 'completed'
      order by r.completed_at desc, r.id limit 1) completed on true
    where q.archived_at is null and q.kind = 'mandatory' and not u.external and u.suspended_at is null and u.erased_at is null
      and (current.id is not null or completed.id is not null) ${visible}
      ${settings?.teamId ? tx`and t.id = ${settings.teamId}` : tx``}
      ${settings?.courseId ? tx`and c.id = ${settings.courseId}` : tx``}
      ${settings?.department ? tx`and u.department = ${settings.department}` : tx``}
    order by t.name, c.title, u.name, q.id, u.id limit 50001`;
  // Never silently truncate counts or an emailed audit report.
  if (rows.length > 50_000) throw new HttpError(422, "report_too_large", "report scope exceeds 50000 assignments");
  return rows.map(({ openId, doneId, dueAt, completedAt, validUntil, ...r }) => ({
    ...r,
    state: stateOf(
      "mandatory",
      [
        ...(openId && dueAt ? [{ status: "open", dueAt, validUntil: null }] : []),
        ...(doneId && completedAt ? [{ status: "completed", dueAt: completedAt, validUntil }] : []),
      ],
      now.getTime(),
    ),
    dueAt: dueAt?.toISOString() ?? null,
    completedAt: completedAt?.toISOString() ?? null,
    validUntil: validUntil?.toISOString() ?? null,
  }));
}

export async function trainingReportOptions(tx: Tx, actor: ReportActor): Promise<TrainingReportOptions> {
  // Facets must remain available when an unfiltered report is too large: users need them to narrow it.
  const { fragment: visible } = await visibility(tx, actor);
  const rows = await tx<
    { teamId: string; team: string; courseId: string; course: string; department: string | null }[]
  >`
    select distinct t.id as team_id, t.name as team, c.id as course_id, c.title as course, u.department
    from training_requirements q join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    join team_members member on member.team_id = t.id join users u on u.id = member.user_id
    where q.archived_at is null and q.kind = 'mandatory' and not u.external and u.suspended_at is null and u.erased_at is null
      and exists (select 1 from training_records r where r.requirement_id = q.id and r.user_id = u.id and r.status <> 'dropped')
      ${visible} order by t.name, c.title, u.department`;
  const teams = new Map(rows.map((r) => [r.teamId, { id: r.teamId, name: r.team }]));
  const courses = new Map(rows.map((r) => [r.courseId, { id: r.courseId, name: r.course }]));
  return {
    teams: [...teams.values()],
    courses: [...courses.values()],
    departments: [...new Set(rows.flatMap((r) => (r.department ? [r.department] : [])))].sort(),
  };
}

/** Current snapshot. A reporting period filters event dates; it never pretends to be a historical as-of view. */
export async function trainingReport(
  tx: Tx,
  actor: ReportActor,
  settings: TrainingReportSettings,
  now = new Date(),
): Promise<TrainingReport> {
  await reconcile(tx, actor.tenantId);
  // Days are the person's, in their zone (ADR 0535 W2, addendum Z6): "from" and "until" name the days a deadline
  // falls on for them; "expiring within N days" runs to the end of their Nth day from today.
  const dayOf = (date: string, zone: string) => localDay(zone, new Date(date));
  const within = (date: string | null, zone: string) =>
    (!settings.from && !settings.until) ||
    (!!date &&
      (!settings.from || dayOf(date, zone) >= settings.from) &&
      (!settings.until || dayOf(date, zone) <= settings.until));
  const rows = (await assignments(tx, actor, settings, now)).filter((r) => {
    if (
      (settings.teamId && r.teamId !== settings.teamId) ||
      (settings.courseId && r.courseId !== settings.courseId) ||
      (settings.department && r.department !== settings.department)
    )
      return false;
    if (settings.kind === "overdue") return r.state === "overdue" && within(r.dueAt ?? r.validUntil, r.timeZone);
    if (settings.kind === "expiring")
      return (
        !!r.validUntil &&
        Date.parse(r.validUntil) >= now.getTime() &&
        dayOf(r.validUntil, r.timeZone) <= addDays(localDay(r.timeZone, now), settings.days) &&
        within(r.validUntil, r.timeZone)
      );
    return within(r.dueAt ?? r.completedAt, r.timeZone);
  });
  const counts = { total: rows.length, done: 0, open: 0, overdue: 0 };
  const groups = new Map<string, TrainingReportGroup>();
  for (const row of rows) {
    counts[row.state]++;
    const value =
      settings.groupBy === "team" ? row.teamId : settings.groupBy === "department" ? row.department : row.managerId;
    const key = JSON.stringify(value);
    const label =
      settings.groupBy === "team" ? row.team : settings.groupBy === "department" ? row.department : row.manager;
    const group = groups.get(key) ?? { key, label, total: 0, done: 0, open: 0, overdue: 0, completionRate: 0 };
    group.total++;
    group[row.state]++;
    group.completionRate = group.done / group.total;
    groups.set(group.key, group);
  }
  return { generatedAt: now.toISOString(), settings, rows, groups: [...groups.values()], counts };
}
