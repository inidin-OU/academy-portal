import type {
  CourseBranchPoint,
  CourseBranchWay,
  CourseDetail,
  CourseWayLink,
  LearningObject,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";

// Deep dives and choices off a course's main path (ADR 0559): reading a person's path, and writing branch points.

/** Every lesson of a course: the main path in order, then the ways of its branch points (ADR 0559). */
export function allLearningObjects(course: CourseDetail): LearningObject[] {
  return [
    ...course.modules.flatMap((m) => m.learningObjects),
    ...(course.branchPoints ?? []).flatMap((p) => p.ways.flatMap((w) => w.learningObjects)),
  ];
}

/**
 * A person's path through a course (ADR 0559): the main path in order, with the ways they chose at choice points
 * placed where the point branches off. Deep dives are not on it.
 */
export function pathLearningObjects(course: CourseDetail, chosenWayIds: ReadonlySet<string>): LearningObject[] {
  const choices = (course.branchPoints ?? []).filter((p) => p.kind === "choice");
  const waysAt = (p: CourseBranchPoint) =>
    p.ways.filter((w) => chosenWayIds.has(w.id)).flatMap((w) => w.learningObjects);
  const out: LearningObject[] = [];
  for (const m of course.modules) {
    for (const lo of m.learningObjects) {
      out.push(lo);
      for (const p of choices)
        if (p.anchor.moduleId === m.id && p.anchor.learningObjectId === lo.id) out.push(...waysAt(p));
    }
    for (const p of choices)
      if (p.anchor.moduleId === m.id && p.anchor.learningObjectId === null) out.push(...waysAt(p));
  }
  return out;
}

/** A branch point as read for a copy (ADR 0559). */
export interface BranchPointInput {
  id: string;
  kind: "deepening" | "choice";
  title: string;
  minCount: number | null;
  anchorModuleId: string;
  anchorLearningObjectId: string | null;
  /** A proposal of the course factory stays one in the copy (ADR 0559). */
  proposed?: boolean;
}

/**
 * Adds a branch point to a course (ADR 0559): after a lesson of the main path, or at the end of one of its
 * modules. Answers its id.
 */
export async function addBranchPoint(
  tx: Tx,
  input: {
    tenantId: string;
    courseId: string;
    kind: "deepening" | "choice";
    anchorModuleId: string;
    anchorLearningObjectId: string | null;
    title?: string;
    minCount?: number | null;
    /** Proposed by the course factory (ADR 0559): a deep dive in a draft, for a trainer to take over or not. */
    proposed?: boolean;
  },
): Promise<string> {
  await tx`select id from courses where id = ${input.courseId} for update`;
  const [row] = await tx<{ id: string }[]>`
    insert into course_branch_points (tenant_id, course_id, kind, anchor_module_id, anchor_learning_object_id, title, min_count, position, proposed)
    select ${input.tenantId}, ${input.courseId}, ${input.kind}, ${input.anchorModuleId}, ${input.anchorLearningObjectId},
           ${input.title ?? ""}, ${input.kind === "choice" ? (input.minCount ?? null) : null}, coalesce(max(position), 0) + 1,
           ${input.kind === "deepening" && !!input.proposed}
    from course_branch_points where course_id = ${input.courseId}
    returning id
  `;
  await tx`update courses set updated_at = now() where id = ${input.courseId}`;
  return row!.id;
}

/** Makes a module a way of a branch point (ADR 0559), with its invitation; null puts it back on the main path. */
export async function setWay(
  tx: Tx,
  moduleId: string,
  way: { branchPointId: string | null; teaser?: string; recommended?: boolean },
): Promise<void> {
  await tx`
    update course_modules set branch_point_id = ${way.branchPointId},
      teaser = ${way.branchPointId ? (way.teaser ?? "") : ""},
      recommended = ${way.branchPointId ? (way.recommended ?? false) : false}
    where id = ${moduleId}
  `;
}

/**
 * Copies a course's branch points onto a copy of it (a translation, ADR 0559): the same kind, title and count,
 * anchored at the copies of their module and lesson, with the copies of their ways. A point whose anchor was not
 * copied is left out, as are its ways' places on it (they stay on the main path of the copy only if copied).
 */
export async function copyBranchPoints(
  tx: Tx,
  tenantId: string,
  courseId: string,
  source: {
    points: BranchPointInput[];
    ways: {
      id: string;
      branchPointId: string | null;
      teaser: string;
      recommended: boolean;
      linkedCourseId?: string | null;
      linkedVersionId?: string | null;
    }[];
    newModule: ReadonlyMap<string, string>;
    newLesson: ReadonlyMap<string, string>;
  },
): Promise<void> {
  for (const p of source.points) {
    const anchorModuleId = source.newModule.get(p.anchorModuleId);
    if (!anchorModuleId) continue;
    const id = await addBranchPoint(tx, {
      tenantId,
      courseId,
      kind: p.kind,
      anchorModuleId,
      anchorLearningObjectId: p.anchorLearningObjectId
        ? (source.newLesson.get(p.anchorLearningObjectId) ?? null)
        : null,
      title: p.title,
      minCount: p.minCount,
      proposed: p.proposed,
    });
    for (const w of source.ways.filter((x) => x.branchPointId === p.id)) {
      const copy = source.newModule.get(w.id);
      if (!copy) continue;
      await setWay(tx, copy, { branchPointId: id, teaser: w.teaser, recommended: w.recommended });
      // A linked way shows the same course on the same version in the copy (ADR 0559 addendum).
      if (w.linkedCourseId)
        await tx`update course_modules set linked_course_id = ${w.linkedCourseId}, linked_version_id = ${w.linkedVersionId ?? null}
          where id = ${copy}`;
    }
  }
}

/** A module of the course's main path that is not in the trash, or a 400 naming what is wrong (ADR 0559). */
export async function requireAnchor(
  tx: Tx,
  courseId: string,
  anchor: { moduleId: string; learningObjectId: string | null },
): Promise<void> {
  const [m] = await tx<{ id: string }[]>`
    select id from course_modules where id = ${anchor.moduleId} and course_id = ${courseId} and branch_point_id is null`;
  if (!m) throw new HttpError(400, "anchor_not_main_path", "a branch hangs at a module of the course's main path");
  if (!anchor.learningObjectId) return;
  const [lo] = await tx<{ id: string }[]>`
    select id from learning_objects where id = ${anchor.learningObjectId} and module_id = ${anchor.moduleId}`;
  if (!lo) throw new HttpError(400, "anchor_not_in_module", "the lesson it branches off belongs to that module");
}

/** Moves a module of a course to right after another one, renumbering the visible modules (ADR 0559). */
export async function placeModuleAfter(tx: Tx, courseId: string, moduleId: string, afterId: string): Promise<void> {
  const rows = await tx<
    { id: string }[]
  >`select id from course_modules where course_id = ${courseId} order by position`;
  const order = rows.map((r) => r.id).filter((id) => id !== moduleId);
  order.splice(order.indexOf(afterId) + 1, 0, moduleId);
  // Two steps, so the unique numbering never sees two rows on one number.
  await tx`update course_modules set position = -position - 1000000 where course_id = ${courseId}`;
  for (const [i, id] of order.entries()) await tx`update course_modules set position = ${i + 1} where id = ${id}`;
}

interface LinkRow {
  wayId: string;
  courseId: string;
  title: string;
  versionNumber: number;
  latestVersionNumber: number;
  available: boolean;
}

/**
 * The linked ways of a course (ADR 0559 addendum): which course each shows, on which version, whether it may be used
 * now, and the lessons it shows – the linked course's main path as the frozen version holds them, with that
 * version's content, only lessons that still exist. A way that may not be used now shows no lessons.
 */
export async function linkedWays(
  tx: Tx,
  courseId: string,
): Promise<Map<string, { link: CourseWayLink; lessons: LearningObject[] }>> {
  const rows = await tx<LinkRow[]>`
    select w.id as way_id, w.linked_course_id as course_id, coalesce(b.title, '') as title,
      coalesce(v.number, 0) as version_number,
      coalesce((select max(number) from course_versions x where x.course_id = b.id), 0)::int as latest_version_number,
      course_link_ok(w.id) as available
    from course_modules w
    -- A course gone from sight (another organisation, deleted) still marks the way as linked, unavailable.
    left join courses b on b.id = w.linked_course_id
    left join course_versions v on v.id = w.linked_version_id
    where w.course_id = ${courseId} and w.linked_course_id is not null`;
  if (!rows.length) return new Map();
  const lessons = await tx<{ wayId: string; lo: Record<string, unknown> }[]>`
    select w.id as way_id, x.l as lo
    from course_modules w
    join course_versions v on v.id = w.linked_version_id
    cross join lateral jsonb_array_elements(v.snapshot -> 'modules') with ordinality m(module, mo)
    cross join lateral jsonb_array_elements(m.module -> 'learningObjects') with ordinality x(l, n)
    where w.course_id = ${courseId} and w.linked_course_id is not null and m.module -> 'branchPointId' is null
      and (x.l ->> 'id')::uuid in (select course_link_lessons(w.id))
    order by w.id, m.mo, x.n`;
  return new Map(
    rows.map((r) => {
      const { wayId, ...link } = r;
      const mine = lessons.filter((l) => l.wayId === wayId).map((l) => lessonFromSnapshot(l.lo, wayId));
      return [wayId, { link, lessons: mine }];
    }),
  );
}

/** A lesson as a version holds it, shown in a way of another course. */
export function lessonFromSnapshot(lo: Record<string, unknown>, moduleId: string): LearningObject {
  return {
    id: String(lo.id),
    moduleId,
    type: lo.type as LearningObject["type"],
    title: String(lo.title ?? ""),
    position: Number(lo.position ?? 0),
    durationSeconds: Number(lo.durationSeconds ?? 0),
    skillTags: Array.isArray(lo.skillTags) ? (lo.skillTags as string[]) : [],
    content: (lo.content ?? {}) as Record<string, unknown>,
  };
}

/** A way with its link, if it has one: then its lessons are the linked course's. */
export function withLink<W extends CourseBranchWay>(
  way: W,
  links: Map<string, { link: CourseWayLink; lessons: LearningObject[] }>,
  off: Map<string, number>,
): W {
  const l = links.get(way.id);
  const marked = off.has(way.id) ? { ...way, classesOff: off.get(way.id)! } : way;
  return l ? { ...marked, linked: l.link, learningObjects: l.lessons } : marked;
}

/** In how many classes each way of a course is switched off (ADR 0559, per class). */
export async function classesOff(tx: Tx, courseId: string): Promise<Map<string, number>> {
  const rows = await tx<{ moduleId: string; n: number }[]>`
    select s.module_id, count(*)::int as n from class_branch_settings s join course_modules w on w.id = s.module_id
    where w.course_id = ${courseId} and not s.enabled group by s.module_id`;
  return new Map(rows.map((r) => [r.moduleId, r.n]));
}

/**
 * A lesson of another course, as a person learns it through a course that links it (ADR 0559 addendum): the
 * linking course is where they learn (`courseId`), the lesson is the frozen version's (content, questions, tests as
 * shown), and the course it comes from is `sourceCourseId`. Undefined when no course they may learn in links it now.
 * The linked course itself stays closed to them (course_access() is not changed).
 */
export async function throughLink(tx: Tx, lessonId: string, userId: string) {
  const [via] = await tx<{ courseId: string; wayId: string; lo: Record<string, unknown>; sourceCourseId: string }[]>`
    select l.course_id, l.way_id, x.l as lo, v.course_id as source_course_id
    from linked_lesson_courses(${lessonId}, ${userId}) l
    join course_versions v on v.id = l.version_id
    cross join lateral jsonb_array_elements(v.snapshot -> 'modules') m(module)
    cross join lateral jsonb_array_elements(m.module -> 'learningObjects') x(l)
    where x.l ->> 'id' = ${lessonId}
    limit 1`;
  if (!via) return undefined;
  return {
    learningObject: lessonFromSnapshot(via.lo, via.wayId),
    courseId: via.courseId,
    courseStatus: "published" as const,
    accessible: true,
    sourceCourseId: via.sourceCourseId,
  };
}

/**
 * A course as a person sees it (ADR 0559, per class and links): without the ways of deep dives and choices their
 * classes switched off, without linked ways whose course's sources (its knowledge audience) they may not read, and
 * without points left with no way.
 */
export async function forPerson(tx: Tx, course: CourseDetail, userId: string): Promise<CourseDetail> {
  const ways = (course.branchPoints ?? []).flatMap((p) => p.ways.map((w) => w.id));
  if (!ways.length) return course;
  const hidden = new Set(
    (
      await tx<{ id: string }[]>`
        select w.id from course_modules w
        where w.id in ${tx(ways)}
          and (not branch_visible(w.id, ${userId})
            or (w.linked_course_id is not null and not course_knowledge_ok(w.linked_course_id, ${userId})))`
    ).map((r) => r.id),
  );
  if (!hidden.size) return course;
  return {
    ...course,
    branchPoints: (course.branchPoints ?? [])
      .map((p) => ({ ...p, ways: p.ways.filter((w) => !hidden.has(w.id)) }))
      .filter((p) => p.ways.length),
  };
}
