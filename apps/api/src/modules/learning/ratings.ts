import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { RateCourseRequest, type CourseRatings, type MyCourseRating } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { can, isStaff, type Claims } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";

const IdParams = z.object({ id: z.uuid() });

/** Whether the person finished a published course they may learn in: all that counts in it (ADR 0559). */
async function finished(tx: Tx, user: Claims, courseId: string): Promise<boolean> {
  const [row] = await tx<{ ok: boolean }[]>`
    select c.status = 'published' and course_access(c.id, ${user.sub})
      and course_completed_at(c.id, ${user.sub}) is not null as ok
    from courses c where c.id = ${courseId}
  `;
  return row?.ok ?? false;
}

const averageOf = (count: number, sum: number) => (count ? Math.round((sum / count) * 10) / 10 : null);

/** 5-star ratings: learners rate a course once they finished it; trainers see the (anonymous) results. */
export async function ratingRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };

  async function mine(tx: Tx, user: Claims, courseId: string): Promise<MyCourseRating> {
    const [course] = await tx<
      { ratingCount: number; ratingSum: number }[]
    >`select rating_count, rating_sum from courses where id = ${courseId}`;
    if (!course) throw notFound("course");
    const [r] = await tx<{ stars: number; comment: string; updatedAt: Date }[]>`
      select stars, comment, updated_at from course_ratings where course_id = ${courseId} and user_id = ${user.sub}
    `;
    return {
      mine: r ? { stars: r.stars, comment: r.comment, updatedAt: r.updatedAt.toISOString() } : null,
      canRate: await finished(tx, user, courseId),
      average: averageOf(course.ratingCount, course.ratingSum),
      count: course.ratingCount,
    };
  }

  app.get("/v1/courses/:id/rating", authed, async (req): Promise<MyCourseRating> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!can(user, "teach") && !(await catalog.canAccess(tx, id, user.sub))) throw notFound("course");
      return mine(tx, user, id);
    });
  });

  app.put("/v1/courses/:id/rating", authed, async (req): Promise<MyCourseRating> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RateCourseRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!(await catalog.canAccess(tx, id, user.sub))) throw notFound("course");
      if (!(await finished(tx, user, id))) throw new HttpError(409, "not_finished", "finish the course to rate it");
      await tx`
        insert into course_ratings (course_id, user_id, tenant_id, stars, comment)
        values (${id}, ${user.sub}, ${user.tid}, ${body.stars}, ${body.comment ?? ""})
        on conflict (course_id, user_id) do update set stars = excluded.stars, comment = excluded.comment, updated_at = now()
      `;
      return mine(tx, user, id);
    });
  });

  /** For trainers: average, distribution and comments, without names. */
  app.get("/v1/courses/:id/ratings", authed, async (req): Promise<CourseRatings> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    if (!isStaff(user)) throw forbidden();
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [course] = await tx<
        { ratingCount: number; ratingSum: number }[]
      >`select rating_count, rating_sum from courses where id = ${id}`;
      if (!course) throw notFound("course");
      const counts = await tx<
        { stars: number; n: number }[]
      >`select stars, count(*)::int as n from course_ratings where course_id = ${id} group by stars`;
      const comments = await tx<{ stars: number; comment: string; updatedAt: Date }[]>`
        select stars, comment, updated_at from course_ratings where course_id = ${id} and comment <> '' order by updated_at desc limit 200
      `;
      const distribution: CourseRatings["distribution"] = [0, 0, 0, 0, 0];
      for (const c of counts) distribution[c.stars - 1] = c.n;
      return {
        average: averageOf(course.ratingCount, course.ratingSum),
        count: course.ratingCount,
        distribution,
        comments: comments.map((c) => ({ ...c, updatedAt: c.updatedAt.toISOString() })),
      };
    });
  });
}
