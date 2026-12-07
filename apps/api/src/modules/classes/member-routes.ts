/** A class's people for trainers: add and remove members, and the learners' progress in the assigned courses. */
import { AddClassMembersRequest, type ClassProgress } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { endOfLocalDay } from "../../time/calendar.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { classCourses } from "./assignments.js";
import { addClassMembers } from "./class-store.js";
import type { ClassContext } from "./context.js";
import { IdParams, MemberParams, overdue, progressFor } from "./shared.js";

/** A class's members: add and remove them, and the class's progress per member and course. */
export function registerClassMemberRoutes({ app, sql, teaching }: ClassContext) {
  app.post("/v1/classes/:id/members", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AddClassMembersRequest, req.body);
    const user = req.user;
    const added = await withTenant(sql, { tenantId: user.tid }, (tx) =>
      addClassMembers(tx, { tenantId: user.tid, userId: user.sub }, id, body.userIds, body.role),
    );
    return { added };
  });

  app.delete("/v1/classes/:id/members/:userId", teaching, async (req) => {
    const { id, userId } = MemberParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`delete from class_members where class_id = ${id} and user_id = ${userId}`;
      if (rows.count === 0) throw notFound("member");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "class.member_removed",
        target: `class:${id}`,
        details: { userId },
      });
    });
    return { ok: true };
  });

  /** Learners × assigned courses, for the teacher's overview. */
  app.get("/v1/classes/:id/progress", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const progress = await withTenant(sql, { tenantId: req.user.tid }, async (tx): Promise<ClassProgress> => {
      const [klass] = await tx`select id from classes where id = ${id}`;
      if (!klass) throw notFound("class");
      const courses = await classCourses(tx, id);
      const learners = await tx<{ userId: string; name: string; email: string; zone: string }[]>`
        select u.id as user_id, u.name, u.email, ${memberZoneSql(tx, tx`u.id`)} as zone from class_members m join users u on u.id = m.user_id
        where m.class_id = ${id} and m.role = 'learner' and u.erased_at is null
        order by u.name
      `;
      const done = await progressFor(
        tx,
        courses.map((c) => c.courseId),
        learners.map((l) => l.userId),
      );
      return {
        courses,
        rows: learners.map(({ zone, ...l }) => {
          const cells = courses.map((c) => {
            const p = done.get(`${c.courseId}:${l.userId}`);
            const completedAt = p?.completedAt ?? null;
            return {
              courseId: c.courseId,
              percent: p?.percent ?? 0,
              completedAt,
              // A date ends at 24:00 in each learner's own zone (ADR 0535, W2).
              overdue: overdue(c.dueOn ? new Date(endOfLocalDay(zone, c.dueOn).getTime() - 1) : c.dueAt, completedAt),
            };
          });
          const last = courses
            .map((c) => done.get(`${c.courseId}:${l.userId}`)?.lastAt?.getTime() ?? 0)
            .reduce((a, b) => Math.max(a, b), 0);
          return { ...l, lastActiveAt: last ? new Date(last).toISOString() : null, cells };
        }),
      };
    });
    return progress;
  });
}
