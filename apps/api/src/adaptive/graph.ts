import type { CourseDetail, PathItem, SkillMastery } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { BKT_DEFAULTS } from "./bkt.js";
import { toSkillMastery } from "./mastery.js";
import { planCourse, topoOrder, type PlannerLo, type PlannerMastery, type PlannerSkill } from "./planner.js";
import { profilingOff } from "../policy/person-rights.js";
import { deepDiveTip } from "./deep-dive-tip.js";

export interface GraphSkill extends PlannerSkill {
  id: string;
}

/**
 * The skills a set of keys touches plus everything they transitively build on,
 * each with its direct prerequisites. Ordered by first appearance in `keys`
 * (prerequisites from outside the set come first), which the planner uses to break ties.
 */
export async function loadSkillClosure(tx: Tx, keys: string[]): Promise<GraphSkill[]> {
  if (!keys.length) return [];
  const rows = await tx<{ id: string; key: string; name: string; prerequisiteKeys: string[] }[]>`
    with recursive closure (id) as (
      select id from skills where key in ${tx(keys)}
      union
      select p.prerequisite_id from skill_prerequisites p join closure c on c.id = p.skill_id
    )
    select s.id, s.key, s.name,
           coalesce(array_agg(pk.key order by pk.key) filter (where pk.key is not null), '{}') as prerequisite_keys
    from skills s
    join closure c on c.id = s.id
    left join skill_prerequisites p on p.skill_id = s.id
    left join skills pk on pk.id = p.prerequisite_id
    group by s.id, s.key, s.name
    order by s.key
  `;
  const appearance = new Map(keys.map((k, i) => [k, i]));
  return rows
    .map((r) => ({ id: r.id, key: r.key, name: r.name, prerequisiteKeys: r.prerequisiteKeys }))
    .sort((a, b) => (appearance.get(a.key) ?? -1) - (appearance.get(b.key) ?? -1));
}

/** Every key that `key` transitively builds on, within the given graph. */
export function ancestors(skills: PlannerSkill[], key: string): Set<string> {
  const byKey = new Map(skills.map((s) => [s.key, s]));
  const out = new Set<string>();
  const stack = [...(byKey.get(key)?.prerequisiteKeys ?? [])];
  while (stack.length) {
    const k = stack.pop()!;
    if (out.has(k) || k === key) continue;
    out.add(k);
    stack.push(...(byKey.get(k)?.prerequisiteKeys ?? []));
  }
  return out;
}

export async function loadMastery(tx: Tx, userId: string, skills: GraphSkill[]): Promise<SkillMastery[]> {
  if (!skills.length) return [];
  const rows = await tx<{ skillId: string; pMastery: number; evidenceCount: number; dueAt: Date | null }[]>`
    select skill_id, p_mastery, evidence_count, due_at from mastery
    where user_id = ${userId} and skill_id in ${tx(skills.map((s) => s.id))}
  `;
  const bySkill = new Map(rows.map((r) => [r.skillId, r]));
  return skills.map((s) => {
    const m = bySkill.get(s.id);
    return toSkillMastery({
      skillId: s.id,
      key: s.key,
      name: s.name,
      pMastery: m?.pMastery ?? BKT_DEFAULTS.init,
      evidenceCount: m?.evidenceCount ?? 0,
      dueAt: m?.dueAt ?? null,
    });
  });
}

export interface CoursePlan {
  items: PathItem[];
  mastery: SkillMastery[];
  /** Whether the learner has done anything in this course yet. */
  engaged: boolean;
}

/** Plans one learner's path through one course (see `planCourse`). */
export async function planForCourse(
  tx: Tx,
  userId: string,
  course: CourseDetail,
  now = new Date(),
): Promise<CoursePlan> {
  const los = course.modules.flatMap((m) => m.learningObjects);
  const progress = los.length
    ? await tx<{ learningObjectId: string; status: string }[]>`
        select learning_object_id, status from lo_progress
        where user_id = ${userId} and learning_object_id in ${tx(los.map((lo) => lo.id))}
      `
    : [];
  const completed = new Set(progress.filter((p) => p.status === "completed").map((p) => p.learningObjectId));
  // A person who objected to profiling or restricted processing (ADR 0293) gets the course's own
  // order, without an estimate of them: the same items, nothing inferred.
  if (await profilingOff(tx, userId)) {
    const items: PathItem[] = los
      .filter((lo) => !completed.has(lo.id))
      .map((lo) => ({
        learningObjectId: lo.id,
        title: lo.title,
        type: lo.type,
        reason: "next",
        detail: "Next in the course",
        why: { code: "next" },
        skillKeys: lo.skillTags,
      }));
    return { items, mastery: [], engaged: progress.length > 0 };
  }
  const courseKeys = [...new Set(los.flatMap((lo) => lo.skillTags))];
  const skills = await loadSkillClosure(tx, courseKeys);
  const mastery = await loadMastery(tx, userId, skills);
  const plannerMastery = new Map<string, PlannerMastery>(
    mastery.map((m) => [
      m.key,
      { pMastery: m.pMastery, evidenceCount: m.evidenceCount, dueAt: m.dueAt ? new Date(m.dueAt) : null },
    ]),
  );
  const plannerLos: PlannerLo[] = los.map((lo) => ({
    id: lo.id,
    title: lo.title,
    type: lo.type,
    skillKeys: lo.skillTags,
    completed: completed.has(lo.id),
  }));
  const items = planCourse(plannerLos, skills, plannerMastery, now);
  // After a failed quiz, a deep dive of the course on what is still being learned (ADR 0559), after the reviews.
  const tip = await deepDiveTip(tx, userId, course, mastery);
  const at = items.findIndex((i) => i.reason !== "review");
  if (tip) items.splice(at < 0 ? items.length : at, 0, tip);
  return {
    items,
    // Only the course's own skills are reported; prerequisites from elsewhere only steer the order.
    mastery: topoOrder(skills).flatMap((k) => (courseKeys.includes(k) ? mastery.filter((m) => m.key === k) : [])),
    engaged: progress.length > 0 || mastery.some((m) => courseKeys.includes(m.key) && m.evidenceCount > 0),
  };
}
