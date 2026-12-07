/**
 * The onboarding routes about one person: read them, send their invitation, deactivate and reactivate them.
 */
import type { FastifyInstance } from "fastify";
import { dutyRoles, IntegrationInvitation, IntegrationPerson, IntegrationPersonStatus } from "@academy/contracts";
import { reserveInvites } from "../../../auth/invite-quota.js";
import { sendLink } from "../../../auth/invitations.js";
import { audit } from "../../../compliance/audit.js";
import { HttpError } from "../../../errors.js";
import { applySessions, setMembershipActive } from "../../identity/membership.js";
import { integrationActor, withIntegrationTenant as withTenant, actorAudit } from "../auth.js";
import { documented } from "../openapi.js";
import { personView } from "../writes.js";
import { Id, acting, person, secured, type OnboardingContext } from "./shared.js";

/** Registers reading a person, their invitation, and deactivation and reactivation, in this order. */
export function registerPeople(app: FastifyInstance, ctx: OnboardingContext) {
  const { deps, mail } = ctx;

  app.get(
    "/v1/integration-api/people/:id",
    documented("Read one person, e.g. the one an event names", {
      response: IntegrationPerson,
      security: secured("people:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "people:read");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      return withTenant(deps.sql, actor, async (tx) => {
        await person(tx, id);
        return personView(tx, id);
      });
    },
  );

  app.post(
    "/v1/integration-api/people/:id/invitation",
    documented("Send a person's invitation (again)", {
      response: IntegrationInvitation,
      security: secured("people:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "people:write");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      await withTenant(deps.sql, actor, async (tx) => {
        const p = await person(tx, id);
        if (p.joinedAt) throw new HttpError(409, "already_joined", "this person has signed in already");
        await audit(tx, {
          ...actorAudit(actor),
          action: "user.invited",
          target: `user:${id}`,
          details: { ...actorAudit(actor).details, via: "integration_api" },
        });
      });
      await reserveInvites(deps, actor.tenantId, 1);
      const sent = await sendLink(mail, "invite", { tenantId: actor.tenantId, userId: id });
      return { personId: id, invitation: sent ? "sent" : "failed" };
    },
  );

  for (const [path, active] of [
    ["deactivate", false],
    ["reactivate", true],
  ] as const) {
    app.post(
      `/v1/integration-api/people/:id/${path}`,
      documented(active ? "Reactivate a person" : "Deactivate a person: sessions end, open trainings drop", {
        response: IntegrationPersonStatus,
        security: secured("people:write"),
      }),
      async (req, reply) => {
        const actor = await integrationActor(req, reply, deps, "people:write");
        if (!actor) return;
        const { id } = Id.parse(req.params);
        const { changed, view } = await withTenant(deps.sql, actor, async (tx) => {
          const p = await person(tx, id);
          // People with administrative duties (administrators, accounting, HR) are deactivated and reactivated in the
          // academy, never by an automation: a machine client holds no one's right to change them.
          if (p.roles.some((r) => dutyRoles.includes(r))) {
            throw new HttpError(
              409,
              "person_is_admin",
              "people with administrative roles are deactivated and reactivated in the academy",
            );
          }
          const changed = await setMembershipActive(tx, acting(actor), id, active);
          return { changed, view: await personView(tx, id) };
        });
        await applySessions(deps.redis, id, changed);
        return { person: view, changed: changed !== null };
      },
    );
  }
}
