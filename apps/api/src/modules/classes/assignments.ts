import type { ClassCourse, CourseAssignmentsView } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { refuseWithoutAccess } from "../../knowledge/course-access.js";
import type { Acting } from "../../compliance/audit.js";
import { memberDueSql } from "../../time/deadlines.js";

/**
 * Courses assigned to classes and people, with their deadlines (ADR 0535, W2): a deadline is an instant (`due_at`,
 * from the automation API or MCP) or a date (`due_on`), which ends at 24:00 of that day in each learner's own zone,
 * read when needed. The class keeps the date; a learner's view gets their own moment.
 */

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const withDueOn = <T extends { dueAt: Date | null; dueOn: string | null }>({ dueOn, ...r }: T) => ({
  ...r,
  dueAt: iso(r.dueAt),
  ...(dueOn ? { dueOn } : {}),
});

/**
 * Assigns a course to a class: `due` is a date ("YYYY-MM-DD", until 24:00 in each learner's zone), an instant, or
 * null. True when the assignment is new.
 */
export async function assignToClass(
  tx: Tx,
  by: Acting,
  courseId: string,
  classId: string,
  due: Date | string | null,
): Promise<boolean> {
  const [klass] = await tx`select id from classes where id = ${classId}`;
  if (!klass) throw notFound("class");
  // Only to people who may read the course's sources (ADR 0020).
  const members = await tx<{ userId: string }[]>`select user_id from class_members where class_id = ${classId}`;
  await refuseWithoutAccess(
    tx,
    courseId,
    members.map((m) => m.userId),
  );
  const [dueAt, dueOn] = typeof due === "string" ? [null, due] : [due, null];
  const [row] = await tx<{ created: boolean }[]>`
    insert into course_class_assignments (tenant_id, course_id, class_id, due_at, due_on, assigned_by)
    values (${by.tenantId}, ${courseId}, ${classId}, ${dueAt}, ${dueOn}, ${by.userId})
    on conflict (course_id, class_id) do update set due_at = excluded.due_at, due_on = excluded.due_on
    returning (xmax = 0) as created
  `;
  return row!.created;
}

/** The courses assigned to a class, with the class's deadline (its date, or its instant). */
export async function classCourses(tx: Tx, classId: string): Promise<ClassCourse[]> {
  const rows = await tx<{ courseId: string; title: string; dueAt: Date | null; dueOn: string | null }[]>`
    select a.course_id, c.title, a.due_at, a.due_on::text as due_on from course_class_assignments a join courses c on c.id = a.course_id
    where a.class_id = ${classId} and c.status <> 'archived'
    order by coalesce(a.due_at, a.due_on + 1) nulls last, c.title
  `;
  return rows.map(withDueOn);
}

/** Who a course is assigned to: its classes with their deadline, and the people with their own moment. */
export async function courseAssignments(tx: Tx, id: string): Promise<CourseAssignmentsView> {
  const [course] = await tx<{ access: "organisation" | "restricted" }[]>`select access from courses where id = ${id}`;
  if (!course) throw notFound("course");
  const classes = await tx<
    { classId: string; name: string; dueAt: Date | null; dueOn: string | null; learners: number }[]
  >`
    select a.class_id, c.name, a.due_at, a.due_on::text as due_on,
      (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'learner') as learners
    from course_class_assignments a join classes c on c.id = a.class_id
    where a.course_id = ${id} order by c.name
  `;
  type Source = "assigned" | "registration" | "purchase";
  const people = await tx<
    { userId: string; name: string; email: string; source: Source; dueAt: Date | null; dueOn: string | null }[]
  >`
    select u.id as user_id, u.name, u.email, e.source, ${memberDueSql(tx, "e", tx`u.id`)} as due_at, e.due_on::text as due_on
    from course_enrollments e join users u on u.id = e.user_id
    where e.course_id = ${id} and e.status = 'active' and u.erased_at is null
    order by u.name
  `;
  return { access: course.access, classes: classes.map(withDueOn), people: people.map(withDueOn) };
}
