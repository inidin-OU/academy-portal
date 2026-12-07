/**
 * Reading and writing classes and their members: used by the class routes and, through routes.ts, by the
 * integration API's onboarding.
 */
import type { ClassAccess, ClassRole, ClassSummary, CreateClassRequest } from "@academy/contracts";
import { isUniqueViolation, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { audit, auditBy, type Acting } from "../../compliance/audit.js";

/** A public class may follow a course of this organisation (ADR 0085); other classes follow none. */
export async function classCourse(
  tx: Tx,
  access: ClassAccess,
  courseId: string | null | undefined,
): Promise<string | null> {
  if (!courseId) return null;
  if (access !== "public") throw new HttpError(400, "class_course_public", "only public classes follow a course");
  const [course] = await tx`select id from courses where id = ${courseId} and status <> 'archived'`;
  if (!course) throw notFound("course");
  return courseId;
}

/** The organisation's classes as summaries (one class when `id` is given): its course, and its learner, teacher and assigned-course counts. */
export async function classSummaries(tx: Tx, id?: string): Promise<ClassSummary[]> {
  const rows = await tx<(Omit<ClassSummary, "createdAt"> & { createdAt: Date })[]>`
    select c.id, c.name, c.description, c.access, c.course_id, co.title as course_title,
      class_creative_space(c.id) as creative_space_id, c.created_at,
      (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'learner') as learners,
      (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'teacher') as teachers,
      (select count(*)::int from course_class_assignments a where a.class_id = c.id) as courses
    from classes c left join courses co on co.id = c.course_id
    where ${id ? tx`c.id = ${id}` : tx`true`}
    order by c.name
  `;
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Keeps only ids of people in this organisation who have not been erased. */
export async function existingPeople(tx: Tx, userIds: string[]): Promise<string[]> {
  if (!userIds.length) return [];
  const rows = await tx<{ id: string }[]>`select id from users where id in ${tx(userIds)} and erased_at is null`;
  return rows.map((r) => r.id);
}

/** Makes a class, from the portal or the integration API. */
export async function createClass(tx: Tx, by: Acting, body: CreateClassRequest): Promise<ClassSummary> {
  try {
    const courseId = await classCourse(tx, body.access, body.courseId);
    const [row] = await tx<{ id: string }[]>`
      insert into classes (tenant_id, name, description, created_by, access, course_id)
      values (${by.tenantId}, ${body.name.trim()}, ${body.description}, ${by.userId}, ${body.access}, ${courseId})
      returning id
    `;
    if (courseId)
      await tx`
      insert into class_members (tenant_id, class_id, user_id, role)
      select tenant_id, ${row!.id}, user_id, 'learner' from course_enrollments where course_id = ${courseId} and status = 'active'
      on conflict (class_id, user_id) do nothing`;
    await audit(tx, auditBy(by, "class.created", `class:${row!.id}`));
    return (await classSummaries(tx, row!.id))[0]!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, "class_exists", "a class with that name already exists");
    throw err;
  }
}

/** Puts people in a class with a role (or changes their role); returns how many rows changed. */
export async function addClassMembers(
  tx: Tx,
  by: Acting,
  classId: string,
  userIds: string[],
  role: ClassRole,
): Promise<number> {
  const [klass] = await tx`select id from classes where id = ${classId}`;
  if (!klass) throw notFound("class");
  const ids = await existingPeople(tx, [...new Set(userIds)]);
  if (ids.length !== new Set(userIds).size)
    throw new HttpError(400, "unknown_user", "some of these people are not in this organisation");
  const rows = await tx`
    insert into class_members ${tx(ids.map((userId) => ({ tenantId: by.tenantId, classId, userId, role })))}
    on conflict (class_id, user_id) do update set role = excluded.role
  `;
  await audit(tx, auditBy(by, "class.members_added", `class:${classId}`, { count: ids.length, role }));
  return rows.count;
}
