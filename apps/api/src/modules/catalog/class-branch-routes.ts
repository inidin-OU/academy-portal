import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { SetClassBranchRequest, type ClassBranchWay } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";

// Deep dives and ways of choices switched on or off per class (ADR 0559, per class).

const Params = z.object({ id: z.uuid(), courseId: z.uuid() });

/** The ways of a course assigned to a class, each with whether the class has it on; 404 when not assigned. */
async function waysFor(tx: Tx, classId: string, courseId: string): Promise<ClassBranchWay[]> {
  const [assigned] = await tx`
    select 1 from course_class_assignments a join classes k on k.id = a.class_id
    where a.class_id = ${classId} and a.course_id = ${courseId}`;
  if (!assigned) throw notFound("course of the class");
  return tx<ClassBranchWay[]>`
    select w.id as module_id, w.title, b.id as branch_point_id, b.kind, b.title as point_title,
      least(coalesce(b.min_count, 1), (select count(*) from course_modules x where x.branch_point_id = b.id))::int as need,
      coalesce(s.enabled, true) as enabled
    from course_modules w
    join course_branch_points b on b.id = w.branch_point_id
    left join class_branch_settings s on s.class_id = ${classId} and s.module_id = w.id
    where w.course_id = ${courseId}
    order by b.position, w.position`;
}

export async function classBranchRoutes(
  app: FastifyInstance,
  { sql, authoring }: { sql: Sql; authoring: { preHandler: preHandlerHookHandler[] } },
) {
  app.get("/v1/classes/:id/courses/:courseId/branches", authoring, async (req) => {
    const { id, courseId } = Params.parse(req.params);
    return { ways: await withTenant(sql, { tenantId: req.user.tid }, (tx) => waysFor(tx, id, courseId)) };
  });

  /**
   * Switches a way on or off for a class. A choice keeps at least as many ways on as it asks for (409
   * `choice_needs_ways`): the requirement never drops for one class unseen.
   */
  app.put("/v1/classes/:id/courses/:courseId/branches", authoring, async (req) => {
    const { id, courseId } = Params.parse(req.params);
    const body = parseBody(SetClassBranchRequest, req.body);
    const user = req.user;
    const ways = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      // Two switches of one choice at once are checked one after the other (ADR 0559).
      await tx`
        select b.id from course_branch_points b join course_modules w on w.branch_point_id = b.id
        where w.id = ${body.moduleId} for update of b`;
      const before = await waysFor(tx, id, courseId);
      const way = before.find((w) => w.moduleId === body.moduleId);
      if (!way) throw notFound("way");
      if (!body.enabled && way.kind === "choice") {
        const on = before.filter(
          (w) => w.branchPointId === way.branchPointId && w.enabled && w.moduleId !== way.moduleId,
        );
        if (on.length < way.need)
          throw new HttpError(
            409,
            "choice_needs_ways",
            "this choice asks for more ways than the class would have on: switch another way on, or lower the number for the course",
          );
      }
      if (body.enabled)
        await tx`delete from class_branch_settings where class_id = ${id} and module_id = ${body.moduleId}`;
      else
        await tx`
          insert into class_branch_settings (tenant_id, class_id, module_id, enabled, updated_by)
          values (${user.tid}, ${id}, ${body.moduleId}, false, ${user.sub})
          on conflict (class_id, module_id) do update set enabled = false, updated_by = ${user.sub}, updated_at = now()`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "class.branch_switched",
        target: `class:${id}`,
        details: { courseId, moduleId: body.moduleId, enabled: body.enabled },
      });
      return waysFor(tx, id, courseId);
    });
    return { ways };
  });
}
