/**
 * The onboarding route that pairs a mentor with a mentee in their shared workspace.
 */
import type { FastifyInstance } from "fastify";
import { IntegrationMentoring, IntegrationMentoringRequest } from "@academy/contracts";
import { audit } from "../../../compliance/audit.js";
import { HttpError, parseBody } from "../../../errors.js";
import { workspaceFor } from "../../mentoring/access.js";
import { integrationActor, withIntegrationTenant as withTenant, actorAudit } from "../auth.js";
import { documented } from "../openapi.js";
import { person, secured, type OnboardingContext } from "./shared.js";

/** Registers the pairing of a mentor with a mentee; a new pair is created with 201 and audited. */
export function registerMentoring(app: FastifyInstance, ctx: OnboardingContext) {
  const { deps } = ctx;

  app.put(
    "/v1/integration-api/mentoring/pairs",
    documented("Pair a mentor with a mentee: their shared workspace", {
      body: IntegrationMentoringRequest,
      response: IntegrationMentoring,
      security: secured("mentoring:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "mentoring:write");
      if (!actor) return;
      const { mentorId, menteeId } = parseBody(IntegrationMentoringRequest, req.body);
      if (mentorId === menteeId) throw new HttpError(400, "validation_failed", "a person doesn't mentor themselves");
      const result = await withTenant(deps.sql, actor, async (tx) => {
        const mentor = await person(tx, mentorId);
        if (!mentor.roles.includes("mentor"))
          throw new HttpError(409, "not_a_mentor", "this person is not a mentor in the organisation");
        await person(tx, menteeId);
        // The workspace is the two people's alone (row-level security): it is made as the mentee's, as their first
        // booking would.
        await tx`select set_config('app.user_id', ${menteeId}, true)`;
        const [had] =
          await tx`select 1 from mentoring_workspaces where mentor_id = ${mentorId} and mentee_id = ${menteeId} and status = 'active'`;
        const workspaceId = await workspaceFor(tx, actor.tenantId, mentorId, menteeId);
        if (!had)
          await audit(tx, {
            ...actorAudit(actor),
            action: "mentoring.paired",
            target: `mentoring-workspace:${workspaceId}`,
            details: { ...actorAudit(actor).details, mentorId, menteeId },
          });
        return { workspaceId, mentorId, menteeId, created: !had };
      });
      return reply.code(result.created ? 201 : 200).send(result);
    },
  );
}
