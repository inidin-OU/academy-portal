"use client";

/** The course editor's tabs and what it works out from the course. */

import { type CourseDetail } from "@academy/contracts";

export const TABS = ["overview", "settings", "content"] as const;
/** Sections of the course settings, so each stays short. */
/** The main path's modules and the ways of its deep dives and choices (ADR 0559). */
export const modulesOf = (course: CourseDetail) => [
  ...course.modules,
  ...(course.branchPoints ?? []).flatMap((p) => p.ways),
];

/** The content tab's parts (#content/files …): the outline, the handouts, the topic graph. */
export const CONTENT_PARTS = ["structure", "files", "graph"] as const;

/** What the editor works out from the course: all its modules, the lesson being edited, the module being added to, how many lessons. */
export function derive(course: CourseDetail, editing: string | null, adding: string | null) {
  const allModules = modulesOf(course);
  const editingLesson = editing
    ? allModules
        .flatMap((module) => module.learningObjects.map((lo) => ({ module, lo })))
        .find((x) => x.lo.id === editing)
    : undefined;
  const addingTo = adding ? allModules.find((m) => m.id === adding) : undefined;
  const loCount = course.modules.reduce((n, m) => n + m.learningObjects.length, 0);
  return { course, allModules, editingLesson, addingTo, loCount };
}

export type Derived = ReturnType<typeof derive>;
