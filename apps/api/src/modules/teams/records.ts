/** Training records: the rounds of required trainings, kept in line with teams and requirements, and team roles. */
import type { MyTraining, Role, TrainingRecordView, TrainingState } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { appendEvent } from "../../events/outbox.js";
import { seeingTrash } from "../../trash/trash.js";
import { audit } from "../../compliance/audit.js";
import { now } from "../../time/clock.js";
import { memberDaysAheadSql, memberMonthsAheadSql, memberTodaySql, memberValidUntil } from "../../time/deadlines.js";

interface RecordRow {
  id: string;
  evidenceKind: TrainingRecordView["evidenceKind"];
  evidenceId: string | null;
  requirementId: string;
  userId: string;
  status: "open" | "completed" | "dropped";
  openedAt: Date;
  dueAt: Date;
  completedAt: Date | null;
  score: string | null;
  passed: boolean | null;
  validUntil: Date | null;
  courseVersionNumber?: number | null;
  mixedVersions?: boolean;
  versionUnknown?: boolean;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** A training record row as the API shows it, with ISO dates. */
export const toRecord = (r: RecordRow): TrainingRecordView => ({
  id: r.id,
  evidenceKind: r.evidenceKind,
  evidenceId: r.evidenceId,
  status: r.status,
  openedAt: r.openedAt.toISOString(),
  dueAt: r.dueAt.toISOString(),
  completedAt: iso(r.completedAt),
  score: r.score === null ? null : Number(r.score),
  passed: r.passed,
  validUntil: iso(r.validUntil),
  courseVersion: r.courseVersionNumber ?? null,
  mixedVersions: r.mixedVersions ?? false,
  versionUnknown: r.versionUnknown ?? false,
});

/**
 * Where a person stands with a requirement, from their rounds (newest first): an open round is
 * yellow until its due date, then red for mandatory trainings; a completed one is green while
 * valid. Optional trainings are never red.
 */
export function stateOf(
  kind: "mandatory" | "optional",
  rounds: { status: string; dueAt: Date | string; validUntil: Date | string | null }[],
  now = Date.now(),
): TrainingState {
  const open = rounds.find((r) => r.status === "open");
  const late = (d: Date | string) => new Date(d).getTime() < now;
  if (open) return kind === "mandatory" && late(open.dueAt) ? "overdue" : "open";
  const done = rounds.find((r) => r.status === "completed");
  if (done && (!done.validUntil || !late(done.validUntil))) return "done";
  return kind === "mandatory" ? "overdue" : "open";
}

/**
 * Whether a person has completed what counts in a course (the main path and the ways that count at its choices,
 * ADR 0559), when, and their result since a moment. Deep dives and ways not taken weigh in neither.
 */
export async function completion(tx: Tx, courseId: string, userId: string, since: Date | null) {
  // A programme (ADR 0042) is done when all its blocks are, from course completions since the round opened.
  const [program] = await tx<{ done: boolean }[]>`
    select program_done(c.id, ${userId}, ${since}) as done from courses c where c.id = ${courseId} and c.kind = 'program'
  `;
  if (program) return { complete: !!program.done, completedAt: program.done ? new Date() : null, score: null };
  const [row] = await tx<{ total: number; done: number; completedAt: Date | null }[]>`
    select count(*)::int as total,
      count(p.learning_object_id) filter (where p.status = 'completed')::int as done,
      max(p.completed_at) as completed_at
    from course_counted_items(${courseId}, ${userId}) lo(id)
    left join lo_progress p on p.learning_object_id = lo.id and p.user_id = ${userId}
  `;
  // The round's result: the best result of each scored item that counts since the round opened, scaled to
  // 0..1, all items weighing the same. Quizzes, SCORM (ADR 0041), LTI tools and cmi5, Tin Can and H5P
  // packages (ADR 0078); items that report only completion give no result and none is made up.
  const [result] = await tx<{ items: number; score: string | null }[]>`
    select count(*)::int as items, avg(best)::numeric(5, 4) as score from (
      select max(a.score) as best from quiz_attempts a join learning_objects q on q.id = a.learning_object_id
      join course_modules qm on qm.id = q.module_id
      where q.id in (select course_counted_items(${courseId}, ${userId})) and a.user_id = ${userId} and a.kind = 'quiz'
        ${since ? tx`and a.created_at >= ${since}` : tx``}
      group by a.learning_object_id
      union all
      select max(least(1, greatest(0, (s.score_raw - coalesce(s.score_min, 0)) / nullif(coalesce(s.score_max, 100) - coalesce(s.score_min, 0), 0)))) as best
      from scorm_attempts s join learning_objects q on q.id = s.learning_object_id
      join course_modules qm on qm.id = q.module_id
      where q.id in (select course_counted_items(${courseId}, ${userId})) and s.user_id = ${userId} and s.score_raw is not null
        ${since ? tx`and s.updated_at >= ${since}` : tx``}
      group by s.learning_object_id
      union all
      -- An LTI tool's final score (AGS, already scoreGiven / scoreMaximum).
      select max(least(1, greatest(0, t.score))) as best from lti_resource_attempts t join learning_objects q on q.id = t.learning_object_id
      join course_modules qm on qm.id = q.module_id
      where q.id in (select course_counted_items(${courseId}, ${userId})) and t.user_id = ${userId} and t.score is not null and t.grading_progress = 'FullyGraded'
        ${since ? tx`and t.created_at >= ${since}` : tx``}
      group by t.learning_object_id
      union all
      -- A package's own result: scaled, else raw within its min and max, from passed, failed or
      -- completed statements (an H5P part's "answered" is not the lesson's result).
      select max(least(1, greatest(0, v))) as best from (
        select p.learning_object_id, case
            when st.statement #> '{result,score,scaled}' is not null then (st.statement #>> '{result,score,scaled}')::float8
            when st.statement #> '{result,score,raw}' is not null and st.statement #> '{result,score,max}' is not null then
              ((st.statement #>> '{result,score,raw}')::float8 - coalesce((st.statement #>> '{result,score,min}')::float8, 0))
              / nullif((st.statement #>> '{result,score,max}')::float8 - coalesce((st.statement #>> '{result,score,min}')::float8, 0), 0)
          end as v
        from package_statements st join package_sessions ps on ps.id = st.session_id
        join package_registrations r on r.id = ps.registration_id join learning_packages p on p.id = r.package_id
        join learning_objects q on q.id = p.learning_object_id join course_modules qm on qm.id = q.module_id
        where q.id in (select course_counted_items(${courseId}, ${userId})) and r.user_id = ${userId}
          and st.statement #>> '{verb,id}' ~ '/(passed|failed|completed)$'
          ${since ? tx`and r.created_at >= ${since}` : tx``}
      ) scored where v is not null
      group by scored.learning_object_id
    ) b`;
  const complete = !!row && row.total > 0 && row.done >= row.total;
  return { complete, completedAt: row?.completedAt ?? null, score: result && result.items > 0 ? result.score : null };
}

/** Closes the person's open rounds for this course once they completed all of it (called on every completion). */
export async function closeRecords(tx: Tx, userId: string, courseId: string): Promise<void> {
  const open = await tx<
    { id: string; tenantId: string; openedAt: Date; recurMonths: number | null; targetId: string }[]
  >`
    select r.id, r.tenant_id, r.opened_at, q.recur_months, q.course_id as target_id from training_records r join training_requirements q on q.id = r.requirement_id
    where r.user_id = ${userId} and r.status = 'open' and (q.course_id = ${courseId} or q.course_id in (
      select b.program_id from program_blocks b join program_courses pc on pc.block_id = b.id where pc.course_id = ${courseId}))
  `;
  if (!open.length) return;
  for (const r of open) {
    const done = await completion(tx, r.targetId, userId, r.openedAt);
    if (!done.complete) continue;
    const [closed] = await tx`
      update training_records set status = 'completed', completed_at = now(), passed = true, score = ${done.score},
        valid_until = case when ${r.recurMonths}::int is null then null
          else ${memberMonthsAheadSql(tx, memberTodaySql(tx, tx`${userId}::uuid`), tx`${r.recurMonths}`, tx`${userId}::uuid`)} end
      where id = ${r.id} and status = 'open' returning id
    `;
    // Its certificate is issued right away (modules/teams/certificates.ts).
    if (closed)
      await appendEvent(
        tx,
        r.tenantId,
        "training.completed",
        { recordId: r.id, userId, courseId: r.targetId },
        `training-records/${r.id}`,
      );
  }
}

/**
 * Brings the rounds in line with teams and requirements: drops open rounds of people who left a
 * team (or of a requirement taken away), opens a round for everyone who needs one, and renews
 * recurring trainings `renew_days` before they run out (resetting the course, whose earlier
 * result stays in the record). A first round counts a completion that is still valid. Runs after
 * every change and in the regular sweep; safe to repeat.
 */
export async function reconcile(
  tx: Tx,
  tenantId: string,
  scope: { teamId?: string; userId?: string; requirementId?: string } = {},
): Promise<number> {
  await tx`
    update training_records r set status = 'dropped', dropped_at = now()
    where r.status = 'open' ${scope.userId ? tx`and r.user_id = ${scope.userId}` : tx``}
      and not exists (
        select 1 from training_requirements q join team_members m on m.team_id = q.team_id
        join users u on u.id = m.user_id and u.erased_at is null and u.suspended_at is null
        where q.id = r.requirement_id and q.archived_at is null and m.user_id = r.user_id
      )
  `;
  const due = await tx<
    {
      requirementId: string;
      courseId: string;
      userId: string;
      dueDays: number;
      recurMonths: number | null;
      lastValidUntil: Date | null;
      lastCompletedAt: Date | null;
    }[]
  >`
    select q.id as requirement_id, q.course_id, m.user_id, q.due_days, q.recur_months,
      last.valid_until as last_valid_until, last.completed_at as last_completed_at
    from training_requirements q
    join team_members m on m.team_id = q.team_id
    join users u on u.id = m.user_id and u.erased_at is null and u.suspended_at is null
    left join lateral (
      select r.valid_until, r.completed_at from training_records r
      where r.requirement_id = q.id and r.user_id = m.user_id and r.status = 'completed'
      order by r.completed_at desc, r.id limit 1
    ) last on true
    where q.archived_at is null
      ${scope.teamId ? tx`and q.team_id = ${scope.teamId}` : tx``}
      ${scope.userId ? tx`and m.user_id = ${scope.userId}` : tx``}
      ${scope.requirementId ? tx`and q.id = ${scope.requirementId}` : tx``}
      and not exists (select 1 from training_records r where r.requirement_id = q.id and r.user_id = m.user_id and r.status = 'open')
      and (last.completed_at is null or (last.valid_until is not null and last.valid_until - make_interval(days => q.renew_days) <= now()))
      -- A course drafted from knowledge goes only to those who may read its sources (ADR 0020):
      -- members who join later (by hand or from a directory) without that get no round; nor, while the course is
      -- paused, members who joined after the pause and never started it (ADR 0566).
      and course_knowledge_ok(q.course_id, m.user_id) and not exists (select 1 from courses c where c.id = q.course_id and c.deactivated_at < m.added_at and last.completed_at is null and not course_started(c.id, m.user_id))
  `;
  for (const d of due) {
    if (d.lastCompletedAt) {
      // Renewal: the course starts over; the round is due when the last one runs out.
      // A programme's renewal starts its member courses over (ADR 0042).
      // Lessons in the trash start over too (ADR 0326).
      await seeingTrash(
        tx,
        () => tx`
        delete from lo_progress where user_id = ${d.userId}
          and learning_object_id in (select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id
            where m.course_id = ${d.courseId} or m.course_id in (
              select pc.course_id from program_courses pc join program_blocks b on b.id = pc.block_id where b.program_id = ${d.courseId}))
      `,
      );
      await tx`
        insert into training_records (tenant_id, requirement_id, user_id, due_at)
        values (${tenantId}, ${d.requirementId}, ${d.userId},
                case when ${d.lastValidUntil}::timestamptz > now() then ${d.lastValidUntil}::timestamptz
                     else ${memberDaysAheadSql(tx, tx`${d.dueDays}`, tx`${d.userId}::uuid`)} end)
        on conflict do nothing
      `;
      continue;
    }
    const earlier = await completion(tx, d.courseId, d.userId, null);
    // Valid until 24:00 of the day `recur_months` after the completion's day, both in the person's zone (W2).
    const until =
      earlier.completedAt && d.recurMonths !== null
        ? await memberValidUntil(tx, d.userId, earlier.completedAt, d.recurMonths)
        : null;
    const valid = earlier.complete && earlier.completedAt && (until === null || until.getTime() > now().getTime());
    if (valid) {
      // Done before it was required, and still valid: counts as this round.
      const [made] = await tx<{ id: string }[]>`
        insert into training_records (tenant_id, requirement_id, user_id, status, due_at, completed_at, score, passed, valid_until, assigned_mail_at)
        values (${tenantId}, ${d.requirementId}, ${d.userId}, 'completed', now(), ${earlier.completedAt}, ${earlier.score}, true,
                ${until}, now())
        returning id
      `;
      await appendEvent(
        tx,
        tenantId,
        "training.completed",
        { recordId: made!.id, userId: d.userId, courseId: d.courseId },
        `training-records/${made!.id}`,
      );
    } else {
      await tx`
        insert into training_records (tenant_id, requirement_id, user_id, due_at)
        values (${tenantId}, ${d.requirementId}, ${d.userId}, ${memberDaysAheadSql(tx, tx`${d.dueDays}`, tx`${d.userId}::uuid`)})
        on conflict do nothing
      `;
    }
  }
  return due.length;
}

/** A person's required trainings with their rounds (for the person themselves). */
export async function myTrainings(tx: Tx, userId: string): Promise<MyTraining[]> {
  const reqs = await tx<
    {
      id: string;
      kind: "mandatory" | "optional";
      teamId: string;
      teamName: string;
      courseId: string;
      courseTitle: string;
    }[]
  >`
    select q.id, q.kind, t.id as team_id, t.name as team_name, c.id as course_id, c.title as course_title
    from training_requirements q join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    join team_members m on m.team_id = q.team_id and m.user_id = ${userId}
    where q.archived_at is null
    order by q.kind, c.title
  `;
  if (!reqs.length) return [];
  const rows = await tx<RecordRow[]>`
    select * from training_records where user_id = ${userId} and requirement_id in ${tx(reqs.map((r) => r.id))} and status <> 'dropped'
    order by coalesce(completed_at, opened_at) desc, id
  `;
  return reqs.map((q) => {
    const rounds = rows.filter((r) => r.requirementId === q.id);
    const open = rounds.find((r) => r.status === "open");
    const done = rounds.find((r) => r.status === "completed");
    return {
      requirementId: q.id,
      team: { id: q.teamId, name: q.teamName },
      course: { id: q.courseId, title: q.courseTitle },
      kind: q.kind,
      state: stateOf(q.kind, rounds),
      dueAt: iso(open?.dueAt ?? null),
      validUntil: iso(done?.validUntil ?? null),
      history: rounds.map(toRecord),
    };
  });
}

/**
 * Who changed a role through a team: the person acting, or null for a sync or rule (`via` then says
 * which). Every role a team gives or takes is on the organisation's record.
 */
export interface RoleChange {
  actorId?: string | null;
  via?: string;
}

/** Which role a team gives to whom, in which organisation. */
export interface TeamRoleGrant {
  tenantId: string;
  teamId: string;
  role: Role;
  userId: string;
}

/** Gives a team's role to a member who doesn't have it yet, remembering that the team gave it. */
export async function grantRole(
  tx: Tx,
  { tenantId, teamId, role, userId }: TeamRoleGrant,
  by: RoleChange = {},
): Promise<boolean> {
  const [added] = await tx`
    update users set roles = array_append(roles, ${role}) where id = ${userId} and not (${role} = any(roles)) returning id
  `;
  if (!added) return false;
  await tx`insert into team_role_grants (tenant_id, team_id, user_id, role) values (${tenantId}, ${teamId}, ${userId}, ${role}) on conflict do nothing`;
  await audit(tx, {
    tenantId,
    actorId: by.actorId ?? null,
    action: "user.role_granted",
    target: `user:${userId}`,
    details: { role, team: teamId, via: by.via ?? "team" },
  });
  return true;
}

/**
 * Takes back a role this team gave, unless another team gave it too. The organisation keeps an
 * administrator, and nobody is left without a role (they become a student). A role kept for the
 * last administrator keeps its grant, so it stays explained and goes once another administrator is
 * there; before, the grant went first and the role stayed with nothing behind it.
 */
export async function withdrawRole(tx: Tx, teamId: string, userId: string, by: RoleChange = {}): Promise<boolean> {
  const [grant] = await tx<
    { role: Role; tenantId: string }[]
  >`select role, tenant_id from team_role_grants where team_id = ${teamId} and user_id = ${userId} for update`;
  if (!grant) return false;
  const [other] =
    await tx`select 1 from team_role_grants where user_id = ${userId} and role = ${grant.role} and team_id <> ${teamId}`;
  if (!other && grant.role === "org_admin") {
    const [another] = await tx`select 1 from users where id <> ${userId} and erased_at is null and suspended_at is null
      and ('org_admin' = any(roles) or 'global_admin' = any(roles)) limit 1`;
    if (!another) {
      await audit(tx, {
        tenantId: grant.tenantId,
        actorId: by.actorId ?? null,
        action: "user.role_kept",
        target: `user:${userId}`,
        details: { role: grant.role, team: teamId, via: by.via ?? "team", reason: "last_administrator" },
      });
      return false;
    }
  }
  await tx`delete from team_role_grants where team_id = ${teamId} and user_id = ${userId}`;
  if (other) return false;
  const [changed] = await tx`
    update users set roles = case when cardinality(array_remove(roles, ${grant.role})) = 0 then '{student}' else array_remove(roles, ${grant.role}) end
    where id = ${userId} and ${grant.role} = any(roles) returning id
  `;
  if (changed)
    await audit(tx, {
      tenantId: grant.tenantId,
      actorId: by.actorId ?? null,
      action: "user.role_withdrawn",
      target: `user:${userId}`,
      details: { role: grant.role, team: teamId, via: by.via ?? "team" },
    });
  return !!changed;
}
