/** The classes a person is in, seen from inside, and public classes they may join. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ClassAccess, MyClassDetail, MyClassSummary, MyClassmate, OpenClass } from "@academy/contracts";
import { avatarUrl } from "../../auth/session.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { progressFor } from "./routes.js";
import { memberDueSql } from "../../time/deadlines.js";

const IdParams = z.object({ id: z.uuid() });

/** What the class route groups share, built once per registration. */
function myClassContext(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };
  return { sql, authed };
}

type MyClassContext = ReturnType<typeof myClassContext>;

/** The classes a person is in, and one of them seen from inside. */
function registerMemberClassRoutes(app: FastifyInstance, shared: MyClassContext): void {
  const { sql, authed } = shared;
  app.get("/v1/me/classes", authed, async (req): Promise<{ classes: MyClassSummary[] }> => {
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<(Omit<MyClassSummary, "teachers"> & { teachers: string[] | null })[]>`
      select c.id, c.name, c.description, c.access, class_creative_space(c.id) as creative_space_id, me.role as my_role,
        (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'learner') as learners,
        (select count(*)::int from course_class_assignments a join courses co on co.id = a.course_id
          where a.class_id = c.id and co.status <> 'archived') as courses,
        (select array_agg(u.name order by u.name) from class_members m join users u on u.id = m.user_id
          where m.class_id = c.id and m.role = 'teacher' and u.erased_at is null) as teachers
      from classes c join class_members me on me.class_id = c.id and me.user_id = ${user.sub}
      where (c.access <> 'internal' or not exists (select 1 from users u where u.id = ${user.sub} and u.external))
      order by c.name
    `,
    );
    return { classes: rows.map((r) => ({ ...r, teachers: r.teachers ?? [] })) };
  });

  app.get("/v1/me/classes/:id", authed, async (req): Promise<{ class: MyClassDetail }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [c] = await tx<
        {
          id: string;
          name: string;
          description: string;
          access: ClassAccess;
          creativeSpaceId: string | null;
          myRole: "learner" | "teacher";
        }[]
      >`
        select c.id, c.name, c.description, c.access, class_creative_space(c.id) as creative_space_id, me.role as my_role
        from classes c join class_members me on me.class_id = c.id and me.user_id = ${user.sub}
        where c.id = ${id} and (c.access <> 'internal' or not exists (select 1 from users u where u.id = ${user.sub} and u.external))
      `;
      if (!c) throw notFound("class");
      const people = await tx<
        { userId: string; name: string; avatarKey: string | null; role: "learner" | "teacher" }[]
      >`
        select u.id as user_id, u.name, u.avatar_key, m.role
        from class_members m join users u on u.id = m.user_id
        where m.class_id = ${id} and u.erased_at is null
        order by u.name
      `;
      const person = (p: (typeof people)[number]): MyClassmate => ({
        userId: p.userId,
        name: p.name,
        avatarUrl: avatarUrl(p.avatarKey),
        me: p.userId === user.sub,
      });
      // When it is due for me: an instant, or 24:00 of its date in my zone (ADR 0535, W2).
      const courses = await tx<{ courseId: string; title: string; dueAt: Date | null; dueOn: string | null }[]>`
        select a.course_id, co.title, ${memberDueSql(tx, "a", tx`${user.sub}::uuid`)} as due_at, a.due_on::text as due_on
        from course_class_assignments a join courses co on co.id = a.course_id where a.class_id = ${id} and co.status <> 'archived' order by 3 nulls last, co.title
      `;
      const progress = await progressFor(
        tx,
        courses.map((x) => x.courseId),
        [user.sub],
      );
      return {
        class: {
          ...c,
          teachers: people.filter((p) => p.role === "teacher").map(person),
          learners: people.filter((p) => p.role === "learner").map(person),
          courses: courses.map((x) => {
            const p = progress.get(`${x.courseId}:${user.sub}`);
            const completedAt = p?.completedAt ?? null;
            return {
              courseId: x.courseId,
              title: x.title,
              dueAt: x.dueAt?.toISOString() ?? null,
              ...(x.dueOn ? { dueOn: x.dueOn } : {}),
              percent: p?.percent ?? 0,
              completedAt,
              overdue: x.dueAt !== null && completedAt === null && x.dueAt.getTime() < Date.now(),
            };
          }),
        },
      };
    });
  });
}

/** Public classes a person may join, and joining one. */
function registerOpenClassRoutes(app: FastifyInstance, shared: MyClassContext): void {
  const { sql, authed } = shared;
  /** Public classes of this organisation the person is not in yet: anyone signed in here may join them. */
  app.get("/v1/me/classes/open", authed, async (req): Promise<{ classes: OpenClass[] }> => {
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<(Omit<OpenClass, "teachers"> & { teachers: string[] | null })[]>`
      select c.id, c.name, c.description, co.title as course_title,
        (select count(*)::int from class_members m where m.class_id = c.id and m.role = 'learner') as learners,
        (select array_agg(u.name order by u.name) from class_members m join users u on u.id = m.user_id
          where m.class_id = c.id and m.role = 'teacher' and u.erased_at is null) as teachers
      from classes c left join courses co on co.id = c.course_id
      where c.access = 'public' and c.archived_at is null
        and not exists (select 1 from class_members me where me.class_id = c.id and me.user_id = ${user.sub})
      order by c.name limit 200
    `,
    );
    return { classes: rows.map((r) => ({ ...r, teachers: r.teachers ?? [] })) };
  });

  /** Joining a public class as a learner. A class that follows a course is joined by enrolling in the course. */
  app.post("/v1/me/classes/:id/join", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [c] = await tx<
        { access: ClassAccess; courseId: string | null; archivedAt: Date | null }[]
      >`select access, course_id, archived_at from classes where id = ${id}`;
      if (!c || c.access !== "public" || c.archivedAt) throw notFound("class");
      if (c.courseId) throw new HttpError(409, "class_course", "join this class by enrolling in its course");
      await tx`insert into class_members (tenant_id, class_id, user_id, role) values (${user.tid}, ${id}, ${user.sub}, 'learner') on conflict (class_id, user_id) do nothing`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "class.joined", target: `class:${id}` });
    });
    return { ok: true };
  });
}

/**
 * The classes a person belongs to, seen from inside: who teaches, who learns alongside them (name
 * and picture only), and the class's courses with their own progress. Teachers' views with
 * everybody's progress stay in routes.ts. Internal classes are for the organisation's own people;
 * learners from its catalog (ADR 0023) see only public classes and private ones they were put in (ADR 0085).
 */
export async function myClassRoutes(app: FastifyInstance, deps: { sql: Sql }) {
  const shared = myClassContext(app, deps);
  registerMemberClassRoutes(app, shared);
  registerOpenClassRoutes(app, shared);
}
