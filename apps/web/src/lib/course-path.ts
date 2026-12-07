import type {
  CourseBranchPoint,
  CourseBranchWay,
  CourseDetail,
  LearningObject,
  LearningObjectType,
} from "@academy/contracts";

// A learner's way through a course with deep dives and choices (ADR 0559): the main path, the ways they chose at
// choices in their place, and – inside a deep dive or a way not chosen – that way's lessons, back to the main path.

const choices = (course: CourseDetail) => (course.branchPoints ?? []).filter((p) => p.kind === "choice");

/** The main path's lessons with the chosen ways of choices where they branch off. */
export function pathOf(course: CourseDetail, chosen: ReadonlySet<string>): LearningObject[] {
  const at = (moduleId: string, lessonId: string | null) =>
    choices(course)
      .filter((p) => p.anchor.moduleId === moduleId && p.anchor.learningObjectId === lessonId)
      .flatMap((p) => p.ways.filter((w) => chosen.has(w.id)).flatMap((w) => w.learningObjects));
  return course.modules.flatMap((m) => [
    ...m.learningObjects.flatMap((lo) => [lo, ...at(m.id, lo.id)]),
    ...at(m.id, null),
  ]);
}

/** The deep dives and choices offered after a lesson: those after it, and at its module's end after the last one. */
export function offersAt(course: CourseDetail, lessonId: string): CourseBranchPoint[] {
  const m = course.modules.find((x) => x.learningObjects.some((lo) => lo.id === lessonId));
  if (!m) return [];
  const last = m.learningObjects.at(-1)?.id === lessonId;
  return (course.branchPoints ?? []).filter(
    (p) =>
      p.anchor.moduleId === m.id &&
      (p.anchor.learningObjectId === lessonId || (last && p.anchor.learningObjectId === null)),
  );
}

/** The lesson a branch hangs after: its anchor lesson, or the last lesson of its module. */
export function anchorLesson(course: CourseDetail, point: CourseBranchPoint): LearningObject | undefined {
  const m = course.modules.find((x) => x.id === point.anchor.moduleId);
  if (!m) return undefined;
  return m.learningObjects.find((lo) => lo.id === point.anchor.learningObjectId) ?? m.learningObjects.at(-1);
}

/** Where the main path goes on after a branch: the next lesson after where it hangs. */
export function returnAfter(course: CourseDetail, point: CourseBranchPoint): LearningObject | undefined {
  const main = course.modules.flatMap((m) => m.learningObjects);
  const from = anchorLesson(course, point);
  return from ? main[main.findIndex((lo) => lo.id === from.id) + 1] : undefined;
}

/** The deep dive or choice and its way a lesson belongs to, if any. */
export function wayOf(
  course: CourseDetail,
  lessonId: string,
): { point: CourseBranchPoint; way: CourseBranchWay } | undefined {
  for (const point of course.branchPoints ?? [])
    for (const way of point.ways) if (way.learningObjects.some((lo) => lo.id === lessonId)) return { point, way };
  return undefined;
}

export interface RoomPath {
  /** The lessons "next" and "back" walk through, and where this lesson stands in them. */
  ordered: LearningObject[];
  index: number;
  lo?: LearningObject;
  next?: LearningObject;
  prev?: LearningObject;
  /** Inside a deep dive or a way: which, and the lesson the main path goes on with. */
  branch?: { point: CourseBranchPoint; way: CourseBranchWay; back?: LearningObject };
}

/**
 * Where a lesson stands for a person: on their path (main path with chosen ways), or inside a deep dive or a way
 * not chosen, whose last lesson leads back to the main path and whose first goes back to where it branched off.
 */
export function roomPath(course: CourseDetail, chosen: ReadonlySet<string>, lessonId: string): RoomPath {
  const found = wayOf(course, lessonId);
  const branch = found && { ...found, back: returnAfter(course, found.point) };
  const path = pathOf(course, chosen);
  const i = path.findIndex((lo) => lo.id === lessonId);
  if (i >= 0) return { ordered: path, index: i, lo: path[i], next: path[i + 1], prev: path[i - 1], branch };
  if (!branch) return { ordered: path, index: -1 };
  const list = branch.way.learningObjects;
  const j = list.findIndex((lo) => lo.id === lessonId);
  return {
    ordered: list,
    index: j,
    lo: list[j],
    next: list[j + 1] ?? branch.back,
    prev: list[j - 1] ?? anchorLesson(course, branch.point),
    branch,
  };
}

/** The room's path from a person's progress: the ways they chose come from it (ADR 0559). */
export const coursePath = (
  course: CourseDetail,
  progress: { branches?: { chosenWayIds: string[] }[] },
  lessonId: string,
) => roomPath(course, new Set((progress.branches ?? []).flatMap((b) => b.chosenWayIds)), lessonId);

/**
 * Lessons a learner marks done themselves: not those that finish by a result (quiz, lab, assignment, SCORM and
 * other packages), by watching (video), by the trainer (session) or by confirming (policy).
 */
const FINISH_BY_THEMSELVES: ReadonlySet<LearningObjectType> = new Set([
  "external",
  "quiz",
  "video",
  "lab",
  "session",
  "scorm",
  "assignment",
  "policy",
]);
export const markableByHand = (type: LearningObjectType) => !FINISH_BY_THEMSELVES.has(type);
