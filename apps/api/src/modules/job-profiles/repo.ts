import {
  can,
  type JobProfile,
  type SkillPerson,
  type SkillGap,
  type SkillAssessment,
  type Role,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Tx } from "../../db/client.js";
import { forbidden, notFound } from "../../errors.js";
import { tenantDaySql } from "../../time/customer.js";
import { managedUserIds } from "../teams/management.js";

export async function actorScope(tx: Tx, claims: Claims, adminPaused: boolean) {
  const [row] = await tx<
    { roles: Role[] }[]
  >`select roles from users where id=${claims.sub} and not external and erased_at is null and suspended_at is null`;
  if (!row) throw forbidden();
  // A reduced access-token scope must not regain permissions from the current DB role.
  const admin = !adminPaused && can(row, "manageHr") && can(claims, "manageHr");
  const managed = await managedUserIds(tx, claims.sub);
  return { id: claims.sub, tenantId: claims.tid, admin, managed };
}
export type Scope = Awaited<ReturnType<typeof actorScope>>;
export async function person(tx: Tx, scope: Scope, userId: string, write = false): Promise<SkillPerson> {
  if (!(scope.admin || scope.managed.includes(userId) || (!write && userId === scope.id))) throw notFound("person");
  const [p] = await tx<SkillPerson[]>`select u.id as user_id,u.name,u.job_title,u.department,a.profile_id
    from users u left join job_profile_assignments a on a.user_id=u.id
    where u.id=${userId} and not u.external and u.erased_at is null and u.suspended_at is null`;
  if (!p) throw notFound("person");
  return p;
}
export async function profiles(tx: Tx): Promise<JobProfile[]> {
  return tx<JobProfile[]>`select p.id,p.name,p.description,p.active,p.revision,
    coalesce((select json_agg(json_build_object('skillId',t.skill_id,'level',t.level) order by s.name,t.skill_id)
      from job_profile_targets t join skills s on s.id=t.skill_id where t.profile_id=p.id),'[]') as targets
    from job_profiles p order by p.name,p.id`;
}
/**
 * The gaps of these people against their job profile. `viewerId` is who looks: a person sees their
 * own learning estimate; others see "not available" while the person objects to profiling or
 * restricts evaluation (ADR 0293, 0301), never a zero. Others see none at all unless the
 * organisation shows the estimate to staff (`staffShown`, ADR 0328): then it reads as no estimate,
 * not as withheld, since it says nothing about the person.
 */
export async function gaps(
  tx: Tx,
  people: SkillPerson[],
  viewerId: string,
  staffShown: boolean,
): Promise<Map<string, SkillGap[]>> {
  const out = new Map<string, SkillGap[]>();
  if (!people.length) return out;
  const rows = await tx<
    {
      userId: string;
      skillId: string;
      name: string;
      target: number;
      level: number | null;
      latestId: string | null;
      expired: boolean;
      withdrawn: boolean;
      learningEstimate: number | null;
      learningEvidence: number;
      learningEstimateWithheld: boolean;
    }[]
  >`
    select a.user_id,t.skill_id,s.name,t.level as target,v.level,v.id as latest_id,
      coalesce(v.valid_until < ${tenantDaySql(tx)},false) as expired,
      (v.withdrawn_at is not null) as withdrawn,
      -- Withheld from others while the person objects to profiling or restricts evaluation (ADR 0293, 0301);
      -- not shown to others at all while the organisation's switch is off or unconfirmed (ADR 0328).
      (${staffShown} and person_profiling_off(a.user_id) and a.user_id <> ${viewerId}) as learning_estimate_withheld,
      case when m.staff_evidence_count > 0 and (a.user_id = ${viewerId} or (${staffShown} and not person_profiling_off(a.user_id))) then m.staff_p_mastery else null end as learning_estimate,
      case when a.user_id = ${viewerId} or (${staffShown} and not person_profiling_off(a.user_id)) then coalesce(m.staff_evidence_count,0) else 0 end as learning_evidence
    from job_profile_assignments a join job_profiles p on p.id=a.profile_id and p.active
    join job_profile_targets t on t.profile_id=p.id join skills s on s.id=t.skill_id
    left join lateral (select id,level,valid_until,withdrawn_at from skill_assessments
      where user_id=a.user_id and skill_id=t.skill_id order by seq desc limit 1) v on true
    left join mastery m on m.user_id=a.user_id and m.skill_id=t.skill_id
    where a.user_id in ${tx(people.map((p) => p.userId))} order by s.name,t.skill_id`;
  for (const r of rows) {
    const status: SkillGap["status"] = r.withdrawn
      ? "withdrawn"
      : r.expired
        ? "expired"
        : r.level === null
          ? "unknown"
          : r.level >= r.target
            ? "met"
            : "gap";
    const list = out.get(r.userId) ?? [];
    list.push({
      skillId: r.skillId,
      name: r.name,
      target: r.target,
      level: status === "met" || status === "gap" ? r.level : null,
      status,
      latestId: r.latestId,
      learningEstimate: r.learningEstimate,
      learningEvidence: r.learningEvidence,
      learningEstimateWithheld: r.learningEstimateWithheld,
    });
    out.set(r.userId, list);
  }
  return out;
}
export async function history(tx: Tx, userId: string): Promise<SkillAssessment[]> {
  const rows = await tx<
    (Omit<SkillAssessment, "createdAt" | "withdrawnAt"> & { createdAt: Date; withdrawnAt: Date | null })[]
  >`
    select a.id,a.skill_id,a.level,a.reason,a.assessor_id,u.name as assessor_name,a.created_at,
      a.valid_until::text,a.withdrawn_at,a.withdrawal_reason
    from skill_assessments a left join users u on u.id=a.assessor_id and u.erased_at is null
    where a.user_id=${userId} order by a.seq desc limit 101`;
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    withdrawnAt: r.withdrawnAt?.toISOString() ?? null,
  }));
}
