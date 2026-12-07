import type { FastifyInstance } from "fastify";
import type { OrganisationTodo, OrganisationTodosView, PrivacyNoticeView } from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { withTenant, type Sql } from "../../db/client.js";
import { organisationRef } from "./shared.js";
import { missingOnline } from "../organisation/audience.js";

/**
 * Who is responsible, for the notices before a feature (ADR 0312): the organisation the session
 * belongs to with its privacy notice (or none yet), and whether the person learns there as a free
 * learner. The web app decides per notice whose comes first; a platform session has no organisation.
 * And the organisation's administrators' to-dos: a privacy notice to add, gone once it is stored.
 */
export async function privacyNoticeRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.get(
    "/v1/me/privacy-notice",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<PrivacyNoticeView> => {
      const user = req.user;
      if (user.kind === "account" || !user.tid) return { organisation: null, external: false };
      const organisation = await organisationRef(sql, user.tid);
      const [u] = await withTenant(
        sql,
        { tenantId: user.tid },
        (tx) => tx<{ external: boolean }[]>`select external from users where id = ${user.sub}`,
      );
      return { organisation, external: u?.external ?? false };
    },
  );

  app.get(
    "/v1/admin/todos",
    { preHandler: [app.authenticate, requirePermission("manageOrg")] },
    async (req): Promise<OrganisationTodosView> => {
      const organisation = await organisationRef(sql, req.user.tid);
      const todos: OrganisationTodo[] = [];
      // An internal organisation informs its own people itself (ADR 0485): nothing to add here.
      const external = organisation?.audience === "external";
      if (organisation && external && !organisation.privacy) todos.push({ kind: "privacy_notice_missing" });
      const state = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => ({
        unconfirmed:
          (await tx`select 1 from tenants where id = ${req.user.tid} and audience_set_at is null`).length > 0,
        missing: external ? await missingOnline(tx) : [],
      }));
      if (state.unconfirmed) todos.push({ kind: "audience_unconfirmed" });
      if (state.missing.length) todos.push({ kind: "legal_texts_missing" });
      // Reports about the organisation's content wait for its decision (ADR 0332); the owner connection reads them.
      const [open] =
        await sql`select 1 from content_notices where tenant_id = ${req.user.tid} and handler = 'organisation' and status = 'open' and category <> 'illegal_child_safety' limit 1`;
      if (open) todos.push({ kind: "content_notices_open" });
      return { todos };
    },
  );
}
