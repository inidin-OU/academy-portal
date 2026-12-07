import type { CourseDetail, PathItem, SkillMastery } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { MASTERED } from "./bkt.js";

/**
 * A deep dive to recommend (ADR 0559): after a quiz of the course the person last failed, the first open lesson of
 * one of the course's own, published deep dives that teaches a skill of that quiz they haven't mastered yet. Never a
 * way that shows another course, a proposal, or one switched off for the person's class. At most one per course;
 * the reason is the existing "still learning" one, so older apps show it as they know it.
 */
export async function deepDiveTip(
  tx: Tx,
  userId: string,
  course: CourseDetail,
  mastery: SkillMastery[],
): Promise<PathItem | null> {
  const dives = (course.branchPoints ?? []).filter((p) => p.kind === "deepening" && !p.proposed);
  const ways = dives.map((p) => p.ways[0]!).filter((w) => w && !w.linked && w.learningObjects.length);
  if (!ways.length) return null;
  const quizzes = course.modules.flatMap((m) => m.learningObjects).filter((lo) => lo.type === "quiz");
  if (!quizzes.length) return null;
  const latest = await tx<{ learningObjectId: string; passed: boolean }[]>`
    select distinct on (learning_object_id) learning_object_id, passed from quiz_attempts
    where user_id = ${userId} and learning_object_id in ${tx(quizzes.map((q) => q.id))}
    order by learning_object_id, created_at desc`;
  const weak = new Set(
    quizzes
      .filter((q) => latest.some((a) => a.learningObjectId === q.id && !a.passed))
      .flatMap((q) => q.skillTags)
      .filter((k) => (mastery.find((m) => m.key === k)?.pMastery ?? 0) < MASTERED),
  );
  if (!weak.size) return null;
  const done = new Set(
    (
      await tx<{ id: string }[]>`
        select learning_object_id as id from lo_progress where user_id = ${userId} and status = 'completed'
          and learning_object_id in ${tx(ways.flatMap((w) => w.learningObjects.map((lo) => lo.id)))}`
    ).map((r) => r.id),
  );
  for (const way of ways) {
    const [seen] = await tx<{ ok: boolean }[]>`select branch_visible(${way.id}, ${userId}) as ok`;
    if (!seen?.ok) continue;
    for (const lo of way.learningObjects) {
      const skill = lo.skillTags.find((k) => weak.has(k));
      if (!skill || done.has(lo.id)) continue;
      const m = mastery.find((x) => x.key === skill);
      const name = m?.name ?? skill;
      const percent = Math.round((m?.pMastery ?? 0) * 100);
      return {
        learningObjectId: lo.id,
        title: lo.title,
        type: lo.type,
        reason: "next",
        detail: `A deep dive on ${name}: still learning (${percent}%)`,
        why: { code: "progress", skill: name, percent },
        skillKeys: lo.skillTags,
      };
    }
  }
  return null;
}
