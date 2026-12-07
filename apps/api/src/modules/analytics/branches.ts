import type { CourseBranchAnalytics, CourseDetail } from "@academy/contracts";
import type { Tx } from "../../db/client.js";

/**
 * Deep dives and choices of a course for its analytics (ADR 0559): per way, how many of the given learners started
 * it, did all its lessons, and chose it at a choice. A way that shows another course counts only what was learned
 * through this one (`linked_lesson_progress`), never that course's own learners.
 */
export async function branchAnalytics(
  tx: Tx,
  course: CourseDetail,
  learnerIds: string[],
): Promise<CourseBranchAnalytics[]> {
  const points = course.branchPoints ?? [];
  const ways = points.flatMap((p) => p.ways);
  if (!ways.length) return [];
  const lessons = ways.flatMap((w) => w.learningObjects.map((lo) => ({ way: w.id, lo: lo.id, linked: !!w.linked })));
  const rows =
    learnerIds.length && lessons.length
      ? await tx<{ userId: string; learningObjectId: string; completed: boolean }[]>`
          select lp.user_id, lp.learning_object_id, lp.status = 'completed' as completed
          from lo_progress lp
          where lp.user_id in ${tx(learnerIds)} and lp.learning_object_id in ${tx(lessons.map((l) => l.lo))}`
      : [];
  const throughHere = new Set(
    learnerIds.length && lessons.some((l) => l.linked)
      ? (
          await tx<{ key: string }[]>`
            select user_id || '/' || learning_object_id as key from linked_lesson_progress
            where course_id = ${course.id} and user_id in ${tx(learnerIds)}`
        ).map((r) => r.key)
      : [],
  );
  const chosen = learnerIds.length
    ? await tx<{ moduleId: string; n: number }[]>`
        select module_id, count(*)::int as n from course_branch_choices
        where module_id in ${tx(ways.map((w) => w.id))} and user_id in ${tx(learnerIds)}
        group by module_id`
    : [];
  return points.map((p) => ({
    branchPointId: p.id,
    kind: p.kind,
    title: p.title,
    minCount: p.minCount,
    ways: p.ways.map((w) => {
      const ids = new Set(w.learningObjects.map((lo) => lo.id));
      const mine = rows.filter(
        (r) => ids.has(r.learningObjectId) && (!w.linked || throughHere.has(`${r.userId}/${r.learningObjectId}`)),
      );
      const people = new Map<string, number>();
      for (const r of mine) if (r.completed) people.set(r.userId, (people.get(r.userId) ?? 0) + 1);
      return {
        wayId: w.id,
        title: w.title,
        linked: !!w.linked,
        lessons: ids.size,
        started: new Set(mine.map((r) => r.userId)).size,
        finished: ids.size ? [...people.values()].filter((n) => n >= ids.size).length : 0,
        chosen: chosen.find((c) => c.moduleId === w.id)?.n ?? 0,
      };
    }),
  }));
}
