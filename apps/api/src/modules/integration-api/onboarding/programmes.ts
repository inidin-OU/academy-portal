/**
 * The onboarding route that reads programmes; they are assigned through enrolments or a class.
 */
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { IntegrationPage, IntegrationProgram } from "@academy/contracts";
import { withIntegrationTenant as withTenant, integrationActor } from "../auth.js";
import { documented } from "../openapi.js";
import { after, page, secured, type OnboardingContext } from "./shared.js";

/** Registers the paged list of the organisation's programmes with their courses in order. */
export function registerProgrammes(app: FastifyInstance, ctx: OnboardingContext) {
  const { deps } = ctx;

  app.get(
    "/v1/integration-api/programs",
    documented("Read programmes", {
      query: IntegrationPage,
      response: z.object({ items: z.array(IntegrationProgram), next: z.uuid().nullable() }),
      security: secured("programs:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "programs:read");
      if (!actor) return;
      const q = IntegrationPage.parse(req.query);
      return withTenant(deps.sql, actor, async (tx) => {
        const rows = await tx<{ id: string; title: string; status: string; courseIds: string[] }[]>`
        select c.id, c.title, c.status,
          array(select pc.course_id from program_blocks b join program_courses pc on pc.block_id = b.id where b.program_id = c.id order by b.position, pc.position) as course_ids
        from courses c where c.kind = 'program' and (${after(q.after)}::uuid is null or c.id > ${after(q.after)}::uuid) order by c.id limit ${q.limit + 1}`;
        return page(
          rows.map((r) => IntegrationProgram.parse(r)),
          q.limit,
        );
      });
    },
  );
}
