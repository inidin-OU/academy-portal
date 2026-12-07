/** The integration API's courses: find a course by its title, or have a trainer create its draft. */
import type { FastifyInstance } from "fastify";
import { IntegrationCourse, IntegrationCourseResult, IntegrationCourseUpsert } from "@academy/contracts";
import { audit } from "../../compliance/audit.js";
import { HttpError, parseBody } from "../../errors.js";
import { integrationActor, withIntegrationTenant as withTenant, actorAudit, type AuthDeps } from "./auth.js";
import { documented } from "./openapi.js";
import { asTrainer, findTrainer } from "./trainer.js";

const secured = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];

/**
 * Find or create a course by its title, as the "find or create" steps of Zapier and n8n do.
 * A new course is a draft, made through the portal's own route by the trainer who authors it.
 */
export async function integrationCourseRoutes(app: FastifyInstance, deps: AuthDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });

  app.put(
    "/v1/integration-api/courses",
    documented("Find a course by its title, or create it as a draft by a trainer", {
      body: IntegrationCourseUpsert,
      response: IntegrationCourseResult,
      security: secured("courses:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "courses:write");
      if (!actor) return;
      const { title, summary, trainerId, trainerEmail } = parseBody(IntegrationCourseUpsert, req.body);
      const found = await withTenant(deps.sql, actor, async (tx) => {
        const [c] =
          await tx`select id, title, status from courses where kind = 'course' and status <> 'archived' and lower(title) = lower(${title}) order by created_at limit 1`;
        if (c) return { course: IntegrationCourse.parse(c), created: false };
        if (!trainerId && !trainerEmail)
          throw new HttpError(400, "validation_failed", "trainerId or trainerEmail: needed to create a course");
        return { trainer: await findTrainer(tx, { id: trainerId, email: trainerEmail }) };
      });
      if ("course" in found) return found;
      const made = (
        await asTrainer(app, deps.config.cell.id, found.trainer, {
          method: "POST",
          url: "/v1/courses",
          payload: { title, summary },
        })
      ).course as { id: string };
      const course = await withTenant(deps.sql, actor, async (tx) => {
        await audit(tx, {
          ...actorAudit(actor),
          action: "course.created_by_integration",
          target: `course:${made.id}`,
          details: { ...actorAudit(actor).details, trainerId: found.trainer.id },
        });
        const [c] = await tx`select id, title, status from courses where id = ${made.id}`;
        return IntegrationCourse.parse(c);
      });
      return reply.code(201).send({ course, created: true });
    },
  );
}
