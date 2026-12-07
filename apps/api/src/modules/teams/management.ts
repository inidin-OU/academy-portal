/** Line management: who a manager sees, employment data and its changes, and the trainings of managed people. */
import type {
  EmploymentPerson,
  EmploymentSource,
  EmploymentFieldSources,
  UpdateEmploymentRequest,
  MyTraining,
  TrainingRecordView,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { stateOf } from "./records.js";

/** Live database scope, never a capability copied into a JWT or trusted from the browser. */
export async function managedUserIds(tx: Tx, actorId: string): Promise<string[]> {
  return (await tx<{ userId: string }[]>`select user_id from managed_training_users(${actorId})`).map((r) => r.userId);
}

/** Whether a person leads a team or manages anyone: then they see "My team". */
export async function managementEnabled(tx: Tx, actorId: string): Promise<boolean> {
  const [r] = await tx`select 1 from users u where u.id = ${actorId} and not u.external
    and u.erased_at is null and u.suspended_at is null
    and (exists (select 1 from team_leads l where l.user_id = u.id)
      or exists (select 1 from managed_training_users(u.id)))`;
  return !!r;
}

/** Everyone's employment data for administrators, with the fields an HR connection owns. */
export async function employmentPeople(tx: Tx): Promise<EmploymentPerson[]> {
  const [hr] = await tx<
    { ownedFields: string[] }[]
  >`select owned_fields from hr_connections where enabled and confirmed_at is not null`;
  const managedBy = Object.fromEntries((hr?.ownedFields ?? []).map((f) => [f, "hr" as const]));
  const people = await tx<
    Omit<EmploymentPerson, "managedBy">[]
  >`select id as user_id, name, email, job_title, department, location,
    employee_number, entry_date::text, manager_id, employment_source as source, employment_field_sources as field_sources,
    (suspended_at is not null) as suspended from users where not external and erased_at is null order by name, id`;
  return people.map((person) => ({ ...person, managedBy }));
}

/**
 * Fields the organisation's HR system leads (ADR 0039) are written by the HR sync alone: SCIM and
 * Entra values for them are dropped, and a change by hand or CSV that differs is refused.
 */
export async function withoutHrFields(
  tx: Tx,
  current: UpdateEmploymentRequest,
  change: UpdateEmploymentRequest,
  source: EmploymentSource,
): Promise<UpdateEmploymentRequest> {
  if (source === "hr") return change;
  const [hr] = await tx<
    { ownedFields: string[] }[]
  >`select owned_fields from hr_connections where enabled and confirmed_at is not null`;
  if (!hr) return change;
  const owned = Object.keys(change).filter((k) => hr.ownedFields.includes(k)) as (keyof UpdateEmploymentRequest)[];
  if (!owned.length) return change;
  const column = {
    jobTitle: "jobTitle",
    department: "department",
    location: "location",
    employeeNumber: "employeeNumber",
    entryDate: "entryDate",
    managerId: "managerId",
  } as const;
  const norm = (v: unknown) => (v === "" || v === undefined ? null : v);
  if (source === "manual") {
    const differs = owned.filter((k) => norm(change[k]) !== norm(current[column[k]]));
    if (differs.length)
      throw new HttpError(409, "field_owned_by_hr", `these fields come from the HR system: ${differs.join(", ")}`, {
        fields: differs,
      });
  }
  const rest = { ...change };
  for (const k of owned) delete rest[k];
  return rest;
}

/** Whose employment data changes, in which organisation, and who changes it (null: a system sync). */
export interface EmploymentTarget {
  tenantId: string;
  actorId: string | null;
  userId: string;
}

/** Serialises hierarchy changes per tenant so two individually valid edits cannot create a cycle. */
export async function updateEmployment(
  tx: Tx,
  { tenantId, actorId, userId }: EmploymentTarget,
  change: UpdateEmploymentRequest,
  source: EmploymentSource,
): Promise<void> {
  await tx`select id from tenants where id = ${tenantId} for update`;
  const [u] = await tx<(UpdateEmploymentRequest & { fieldSources: EmploymentFieldSources })[]>`
    select id, job_title, department, location, employee_number, entry_date::text, manager_id, employment_field_sources as field_sources
    from users where id = ${userId} and not external and erased_at is null
  `;
  if (!u) throw notFound("user");
  change = await withoutHrFields(tx, u, change, source);
  if (change.managerId) {
    const [manager] =
      await tx`select id from users where id = ${change.managerId} and not external and erased_at is null and suspended_at is null`;
    if (!manager) throw new HttpError(400, "invalid_manager", "choose an active person in this organisation");
    const ancestors = await tx<{ id: string; depth: number; cycle: boolean }[]>`
      with recursive chain as (
        select id, manager_id, array[id] as path, 1 as depth, false as cycle from users where id = ${change.managerId}
        union all
        select u.id, u.manager_id, c.path || u.id, c.depth + 1, u.id = any(c.path)
        from chain c join users u on u.id = c.manager_id where not c.cycle and c.depth < 100
      ) select id, depth, cycle from chain`;
    if (ancestors.some((a) => a.id === userId || a.cycle || a.depth >= 100))
      throw new HttpError(400, "manager_cycle", "the reporting line would be circular or too deep");
  }
  const columns: Record<string, unknown> = { employment_source: source };
  const fieldSources = { ...u.fieldSources };
  const supplied: string[] = [];
  const at = new Date().toISOString();
  const fields = {
    jobTitle: "job_title",
    department: "department",
    location: "location",
    employeeNumber: "employee_number",
    entryDate: "entry_date",
    managerId: "manager_id",
  } as const;
  for (const [key, column] of Object.entries(fields)) {
    const value = change[key as keyof UpdateEmploymentRequest];
    if (value === undefined) continue;
    const field = key as keyof UpdateEmploymentRequest;
    const normal = value === "" ? null : value;
    if (normal === (u[field] ?? null) && fieldSources[field]?.source === source) continue;
    columns[column] = normal;
    fieldSources[field] = { source, updatedAt: at };
    supplied.push(key);
  }
  if (Object.keys(columns).length === 1) return;
  columns.employment_field_sources = tx.json(fieldSources);
  await tx`update users set ${tx(columns)} where id = ${userId}`;
  // Field names, not HR values, go into the long-lived audit log.
  await audit(tx, {
    tenantId,
    actorId,
    action: "user.employment_changed",
    target: `user:${userId}`,
    details: { source, fields: supplied },
  });
}

/** Two queries for the whole visible population; the same round/state model as My trainings. */
export async function trainingsForPeople(tx: Tx, ids: string[]): Promise<Map<string, MyTraining[]>> {
  const result = new Map<string, MyTraining[]>();
  if (!ids.length) return result;
  const reqs = await tx<
    {
      userId: string;
      requirementId: string;
      kind: "mandatory" | "optional";
      teamId: string;
      teamName: string;
      courseId: string;
      courseTitle: string;
    }[]
  >`
    select m.user_id, q.id as requirement_id, q.kind, t.id as team_id, t.name as team_name, c.id as course_id, c.title as course_title
    from training_requirements q join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    join team_members m on m.team_id = q.team_id
    where q.archived_at is null and m.user_id in ${tx(ids)} order by q.kind, c.title`;
  const records = await tx<{ userId: string; requirementId: string; history: TrainingRecordView[] }[]>`
    select user_id, requirement_id, json_agg(json_build_object('id', id, 'status', status,
      'openedAt', opened_at, 'dueAt', due_at, 'completedAt', completed_at, 'score', score,
      'passed', passed, 'validUntil', valid_until, 'evidenceKind', evidence_kind, 'evidenceId', evidence_id)
      order by coalesce(completed_at, opened_at) desc, id) as history
    from training_records where user_id in ${tx(ids)} and status <> 'dropped' group by user_id, requirement_id`;
  const history = new Map(records.map((r) => [`${r.userId}/${r.requirementId}`, r.history]));
  for (const q of reqs) {
    const rounds = history.get(`${q.userId}/${q.requirementId}`) ?? [];
    const open = rounds.find((r) => r.status === "open");
    const done = rounds.find((r) => r.status === "completed");
    const list = result.get(q.userId) ?? [];
    list.push({
      requirementId: q.requirementId,
      team: { id: q.teamId, name: q.teamName },
      course: { id: q.courseId, title: q.courseTitle },
      kind: q.kind,
      state: stateOf(q.kind, rounds),
      dueAt: open?.dueAt ?? null,
      validUntil: done?.validUntil ?? null,
      history: rounds,
    });
    result.set(q.userId, list);
  }
  return result;
}
