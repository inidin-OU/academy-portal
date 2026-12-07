import type { FastifyInstance } from "fastify";
import { SetOrganisationAudienceRequest } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audienceView, setAudience } from "./audience.js";

/**
 * Admin → Organisation → Use (ADR 0485): who the organisation serves, only its own people or
 * outsiders too. Set at sign-up, confirmed or changed here by a global administrator in the portal,
 * never with an access token.
 */
export async function organisationAudienceRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.get(
    "/v1/admin/organisation/audience",
    // Accounting reads it too: the sales part of the administration follows it.
    { preHandler: [app.authenticate, requirePermission("manageOrg", "manageFinance")] },
    async (req) => withTenant(sql, { tenantId: req.user.tid }, audienceView),
  );

  app.put(
    "/v1/admin/organisation/audience",
    { preHandler: [app.authenticate, requirePermission("grantRoles")] },
    async (req) => {
      if (req.user.via) throw forbidden();
      const body = parseBody(SetOrganisationAudienceRequest, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      return withTenant(sql, { tenantId }, async (tx) => {
        await setAudience(tx, actorId, body.audience, body.staffInformed ?? false);
        return audienceView(tx);
      });
    },
  );
}
