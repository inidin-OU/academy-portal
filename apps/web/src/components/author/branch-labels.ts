import type { CourseBranchPoint, CourseDetail, CourseModule } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";

type T = ReturnType<typeof useI18n>["t"];

/** A module's minutes, from its lessons. */
export const minutesOf = (m: CourseModule) =>
  Math.round(m.learningObjects.reduce((sum, lo) => sum + lo.durationSeconds, 0) / 60);

/** The deep dives and choices that hang after a lesson (or, with null, at the end of a module) (ADR 0559). */
export const branchesAt = (course: CourseDetail, moduleId: string, learningObjectId: string | null) =>
  (course.branchPoints ?? []).filter(
    (p) => p.anchor.moduleId === moduleId && p.anchor.learningObjectId === learningObjectId,
  );

/** Where a branch hangs, as learners count: "after 3.2" or "at the end of module 3". */
export function anchorLabel(
  course: CourseDetail,
  anchor: CourseBranchPoint["anchor"] | { anchor: CourseBranchPoint["anchor"] },
  t: T,
): string {
  const a = "anchor" in anchor ? anchor.anchor : anchor;
  const index = course.modules.findIndex((m) => m.id === a.moduleId);
  if (index < 0) return "";
  const lesson = a.learningObjectId
    ? course.modules[index]!.learningObjects.findIndex((lo) => lo.id === a.learningObjectId)
    : -1;
  return lesson >= 0
    ? t("author.branches.afterLesson", { n: `${index + 1}.${lesson + 1}` })
    : t("author.branches.atModuleEnd", { n: index + 1 });
}

/** Every place a branch may hang, in the order of the main path: after each lesson, then the module's end. */
export function anchorOptions(course: CourseDetail, t: T) {
  return course.modules.flatMap((m, i) => [
    ...m.learningObjects.map((lo, j) => ({
      value: `${m.id}:${lo.id}`,
      label: `${t("author.branches.afterLesson", { n: `${i + 1}.${j + 1}` })} – ${lo.title}`,
    })),
    { value: `${m.id}:`, label: `${t("author.branches.atModuleEnd", { n: i + 1 })} – ${m.title}` },
  ]);
}

/** The anchor an option stands for. */
export const anchorOf = (value: string) => {
  const [moduleId, learningObjectId] = value.split(":");
  return { moduleId: moduleId!, learningObjectId: learningObjectId || null };
};
