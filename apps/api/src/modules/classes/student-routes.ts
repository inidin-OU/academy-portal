/** One student at a glance for trainers: classes, courses with progress and due dates, quizzes, badges. */
import type { ClassRole, StudentOverview } from "@academy/contracts";
import { withTenant, type Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { toUser, type UserRow } from "../../auth/session.js";
import { memberDueSql } from "../../time/deadlines.js";
import type { ClassContext } from "./context.js";
import { IdParams, iso, overdue, progressFor } from "./shared.js";

/** One learner as a trainer sees them: their classes, courses, progress and quiz results. */
export function registerStudentRoutes({ app, sql, teaching }: ClassContext) {
  app.get("/v1/students/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const overview = await withTenant(sql, { tenantId: req.user.tid }, (tx) => studentOverview(tx, id));
    return overview;
  });
}

async function studentOverview(tx: Tx, id: string): Promise<StudentOverview> {
  const [u] = await tx<UserRow[]>`select * from users where id = ${id}`;
  if (!u) throw notFound("person");
  const classes = await tx<{ id: string; name: string; role: ClassRole }[]>`
    select c.id, c.name, m.role from class_members m join classes c on c.id = m.class_id where m.user_id = ${id} order by c.name
  `;
  const { courses, done } = await studentCourses(tx, id);
  const quizzes = await tx<
    {
      learningObjectId: string;
      title: string;
      courseTitle: string;
      bestScore: number;
      attempts: number;
      lastAt: Date;
    }[]
  >`
    select lo.id as learning_object_id, lo.title, c.title as course_title, max(a.score)::float as best_score, count(*)::int as attempts, max(a.created_at) as last_at
    from quiz_attempts a join learning_objects lo on lo.id = a.learning_object_id
    join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where a.user_id = ${id}
    group by lo.id, lo.title, c.title
    order by max(a.created_at) desc
    limit 50
  `;
  const badges = await tx<{ id: string; name: string; training: boolean; issuedAt: Date; revokedAt: Date | null }[]>`
    select b.id, coalesce(c.title, b.course_title, '') as name, b.training_record_id is not null as training, b.issued_at, b.revoked_at from badges b left join courses c on c.id = b.course_id
    where b.user_id = ${id} order by b.issued_at desc
  `;
  const [last] = await tx<{ at: Date | null }[]>`select max(updated_at) as at from lo_progress where user_id = ${id}`;
  return {
    user: {
      ...toUser(u),
      status: u.erasedAt ? "erased" : u.lastSignInAt ? "active" : "invited",
      lastSignInAt: iso(u.lastSignInAt),
    },
    classes,
    courses: courses.map((c) => {
      const p = done.get(`${c.courseId}:${id}`);
      const completedAt = p?.completedAt ?? null;
      return {
        courseId: c.courseId,
        title: c.title,
        percent: p?.percent ?? 0,
        completedAt,
        dueAt: iso(c.dueAt),
        overdue: overdue(c.dueAt, completedAt),
        lastActivityAt: iso(p?.lastAt),
        via: c.via,
      };
    }),
    quizzes: quizzes.map((q) => ({ ...q, lastAt: q.lastAt.toISOString() })),
    badges: badges.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.training ? "training" : "course",
      issuedAt: b.issuedAt.toISOString(),
      revoked: b.revokedAt !== null,
    })),
    lastActivityAt: iso(last?.at),
  };
}

/** The courses the student has or has started, how they came to them and the earliest due date, with the progress. */
async function studentCourses(tx: Tx, id: string) {
  const courses = await tx<
    { courseId: string; title: string; dueAt: Date | null; via: StudentOverview["courses"][number]["via"] }[]
  >`
    select c.id as course_id, c.title,
      (select min(d) from (
         select ${memberDueSql(tx, "e", tx`${id}::uuid`)} as d from course_enrollments e where e.course_id = c.id and e.user_id = ${id} and e.status = 'active'
         union all
         select ${memberDueSql(tx, "a", tx`${id}::uuid`)} from course_class_assignments a join class_members m on m.class_id = a.class_id where a.course_id = c.id and m.user_id = ${id}
       ) due) as due_at,
      coalesce(
        (select e.source from course_enrollments e where e.course_id = c.id and e.user_id = ${id} and e.status = 'active'),
        case when exists (select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id where a.course_id = c.id and m.user_id = ${id})
             then 'class' else 'organisation' end
      ) as via
    from courses c
    where course_access(c.id, ${id})
      and (c.access = 'restricted'
           or exists (select 1 from lo_progress p join learning_objects lo on lo.id = p.learning_object_id join course_modules cm on cm.id = lo.module_id
                      where cm.course_id = c.id and p.user_id = ${id})
           or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = ${id} and e.status = 'active')
           or exists (select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id where a.course_id = c.id and m.user_id = ${id}))
    order by c.title
  `;
  const done = await progressFor(
    tx,
    courses.map((c) => c.courseId),
    [id],
  );
  return { courses, done };
}
