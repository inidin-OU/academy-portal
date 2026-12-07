import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LmsGuestFunctions } from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { lmsGuestFunctions } from "../../auth/lms-guests.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * What a course opens for people from a foreign LMS (ADR 0429, point 6): the AI tutor of the course
 * and reading aloud, for every cmi5 package and LTI link of it. Everything off by default; trainers
 * choose it with the export.
 */
export async function lmsGuestRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const course = async (tenantId: string, id: string) => {
    const [c] = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<{ id: string }[]>`select id from courses where id = ${id}`,
    );
    if (!c) throw new HttpError(404, "not_found", "course not found");
  };

  app.get("/v1/courses/:id/lms-functions", authoring, async (req): Promise<LmsGuestFunctions> => {
    const { id } = IdParams.parse(req.params);
    await course(req.user.tid, id);
    return lmsGuestFunctions(sql, req.user.tid, id);
  });

  app.put("/v1/courses/:id/lms-functions", authoring, async (req): Promise<LmsGuestFunctions> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(LmsGuestFunctions, req.body);
    await course(req.user.tid, id);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await tx`
        insert into lms_guest_functions (course_id, tenant_id, tutor, read_aloud, updated_by)
        values (${id}, ${user.tid}, ${body.tutor}, ${body.readAloud}, ${user.sub})
        on conflict (course_id) do update set tutor = excluded.tutor, read_aloud = excluded.read_aloud, updated_by = excluded.updated_by, updated_at = now()`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.lms_functions",
        target: `course:${id}`,
        details: body,
      });
    });
    return body;
  });
}
