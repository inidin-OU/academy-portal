/** The class itself for trainers: list, make, read, change and delete a class. */
import {
  CreateClassRequest,
  UpdateClassRequest,
  type ClassAccess,
  type ClassDetail,
  type ClassRole,
} from "@academy/contracts";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { classCourses } from "./assignments.js";
import { classCourse, classSummaries, createClass } from "./class-store.js";
import type { ClassContext } from "./context.js";
import { IdParams, iso } from "./shared.js";

/** The classes themselves: list, create, read, change and delete a class. */
export function registerClassRoutes({ app, sql, teaching }: ClassContext) {
  app.get("/v1/classes", teaching, async (req) => {
    const classes = await withTenant(sql, { tenantId: req.user.tid }, (tx) => classSummaries(tx));
    return { classes };
  });

  app.post("/v1/classes", teaching, async (req, reply) => {
    const body = parseBody(CreateClassRequest, req.body);
    const user = req.user;
    const klass = await withTenant(sql, { tenantId: user.tid }, (tx) =>
      createClass(tx, { tenantId: user.tid, userId: user.sub }, body),
    );
    return reply.status(201).send({ class: klass });
  });

  app.get("/v1/classes/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const detail = await withTenant(sql, { tenantId: req.user.tid }, async (tx): Promise<ClassDetail> => {
      const [summary] = await classSummaries(tx, id);
      if (!summary) throw notFound("class");
      const members = await tx<
        { userId: string; name: string; email: string; role: ClassRole; lastSignInAt: Date | null }[]
      >`
        select u.id as user_id, u.name, u.email, m.role, u.last_sign_in_at
        from class_members m join users u on u.id = m.user_id
        where m.class_id = ${id}
        order by m.role desc, u.name
      `;
      return {
        ...summary,
        members: members.map((m) => ({ ...m, lastSignInAt: iso(m.lastSignInAt) })),
        assignments: await classCourses(tx, id),
      };
    });
    return { class: detail };
  });

  app.patch("/v1/classes/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateClassRequest, req.body);
    try {
      const klass = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        const [current] = await tx<
          { access: ClassAccess; courseId: string | null }[]
        >`select access, course_id from classes where id = ${id} for update`;
        if (!current) throw notFound("class");
        const access = body.access ?? current.access;
        const courseId =
          body.courseId === undefined
            ? access === "public"
              ? current.courseId
              : null
            : await classCourse(tx, access, body.courseId);
        await tx`
          update classes set name = coalesce(${body.name?.trim() ?? null}, name), description = coalesce(${body.description ?? null}, description),
            access = ${access}, course_id = ${courseId}
          where id = ${id}
        `;
        // Learners already enrolled in the class's new course come along.
        if (courseId && courseId !== current.courseId)
          await tx`
          insert into class_members (tenant_id, class_id, user_id, role)
          select tenant_id, ${id}, user_id, 'learner' from course_enrollments where course_id = ${courseId} and status = 'active'
          on conflict (class_id, user_id) do nothing`;
        return (await classSummaries(tx, id))[0]!;
      });
      return { class: klass };
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "class_exists", "a class with that name already exists");
      throw err;
    }
  });

  /** Deleting a class removes its memberships and assignments; people and their progress stay. */
  app.delete("/v1/classes/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`delete from classes where id = ${id}`;
      if (rows.count === 0) throw notFound("class");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "class.deleted", target: `class:${id}` });
    });
    return { ok: true };
  });
}
