/** Assigning courses for trainers: to a class or to people, with a due date, and taking an assignment back. */
import { AssignCourseRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { refuseWithoutAccess } from "../../knowledge/course-access.js";
import { audit } from "../../compliance/audit.js";
import { assignToClass, courseAssignments } from "./assignments.js";
import { existingPeople } from "./class-store.js";
import { requireOpenCourse } from "../catalog/lifecycle.js";
import type { ClassContext } from "./context.js";
import { ClassParams, IdParams, MemberParams } from "./shared.js";

/** Course assignments: assign a course to classes or people, take an assignment back, list a course's assignments. */
export function registerAssignRoutes({ app, sql, teaching }: ClassContext) {
  /** Assigns a course to a class and/or individual people, with an optional due date. */
  app.post("/v1/courses/:id/assign", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AssignCourseRequest, req.body);
    const user = req.user;
    const dueAt = body.dueAt ? new Date(body.dueAt) : null;
    const dueOn = body.dueOn ?? null;
    const result = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      // Not into an archived or a paused course (ADR 0566).
      await requireOpenCourse(tx, id);
      let people = 0;
      if (body.classId)
        await assignToClass(tx, { tenantId: user.tid, userId: user.sub }, id, body.classId, dueOn ?? dueAt);
      if (body.userIds?.length) {
        const wanted = [...new Set(body.userIds)];
        const ids = await existingPeople(tx, wanted);
        if (ids.length !== wanted.length)
          throw new HttpError(400, "unknown_user", "some of these people are not in this organisation");
        await refuseWithoutAccess(tx, id, ids);
        // A purchase or registration stays what it was; only the due date and status follow the assignment.
        const rows = await tx`
          insert into course_enrollments ${tx(ids.map((userId) => ({ tenantId: user.tid, courseId: id, userId, source: "assigned", dueAt, dueOn })))}
          on conflict (course_id, user_id) do update set due_at = excluded.due_at, due_on = excluded.due_on, status = 'active'
        `;
        people = rows.count;
      }
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.assigned",
        target: `course:${id}`,
        details: { classId: body.classId ?? null, people, dueAt: body.dueAt ?? null },
      });
      return { people };
    });
    return { ok: true, ...result };
  });

  app.delete("/v1/courses/:id/assign/classes/:classId", teaching, async (req) => {
    const { id, classId } = ClassParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`delete from course_class_assignments where course_id = ${id} and class_id = ${classId}`;
      if (rows.count === 0) throw notFound("assignment");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.unassigned",
        target: `course:${id}`,
        details: { classId },
      });
    });
    return { ok: true };
  });

  /** Removes a person's own access (assignment, registration or purchase). Refunds are handled separately. */
  app.delete("/v1/courses/:id/assign/people/:userId", teaching, async (req) => {
    const { id, userId } = MemberParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows =
        await tx`update course_enrollments set status = 'revoked' where course_id = ${id} and user_id = ${userId} and status = 'active'`;
      if (rows.count === 0) throw notFound("assignment");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.unassigned",
        target: `course:${id}`,
        details: { userId },
      });
    });
    return { ok: true };
  });

  app.get("/v1/courses/:id/assignments", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, (tx) => courseAssignments(tx, id));
  });
}
