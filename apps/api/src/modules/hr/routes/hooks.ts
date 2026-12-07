/** The HR system's signed webhooks: configuring their signing secret and removing them. */
import type { FastifyInstance } from "fastify";
import { SaveHrWebhookRequest } from "@academy/contracts";
import { documented } from "../../integration-api/openapi.js";
import { audit } from "../../../compliance/audit.js";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { assertHrAdmin } from "../../../hr/sync.js";
import { F_HR_HOOK_SECRETS, type HrHookSecrets } from "../../../hr/hooks.js";
import type { HrRouteContext, Row } from "./context.js";

/** Registers the route that configures the webhooks with a new signing secret, keeping the last one a week. */
export function registerHookSetup(app: FastifyInstance, ctx: HrRouteContext) {
  const { sql, keyring, admins, view } = ctx;
  /** Secrets are entered from Personio's one-time signing-secret response, never returned. */
  app.post(
    "/v1/admin/hr/hook",
    { ...admins, ...documented("Configure signed Personio webhooks", { body: SaveHrWebhookRequest }) },
    async (req) => {
      const user = req.user;
      const body = parseBody(SaveHrWebhookRequest, req.body);
      const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        await tx`select id from tenants where id = ${user.tid} for update`;
        await assertHrAdmin(tx, user.sub);
        const [old] = await tx<Row[]>`select * from hr_connections for update`;
        if (!old) throw notFound("HR connection");
        if (!["personio", "frappe", "factorial", "hibob"].includes(old.kind))
          throw new HttpError(
            400,
            "hr_webhook_unsupported",
            "This HR system sends no webhooks; the daily run keeps people up to date.",
          );
        if (old.kind === "personio" && !body.companyId)
          throw new HttpError(400, "validation_failed", "companyId: Personio's company id is needed");
        const previous =
          old.hookSecrets && old.hookCompanyId === body.companyId
            ? await keyring.openJson<HrHookSecrets>(tx, user.tid, F_HR_HOOK_SECRETS, old.hookSecrets)
            : null;
        const secrets: HrHookSecrets = {
          current: body.signingSecret,
          previous:
            previous?.current === body.signingSecret
              ? previous.previous
              : previous
                ? { value: previous.current, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() }
                : null,
        };
        const sealed = await keyring.sealJson(tx, user.tid, F_HR_HOOK_SECRETS, secrets);
        const [row] = await tx<
          Row[]
        >`update hr_connections set hook_company_id = ${body.companyId ?? null}, hook_secrets = ${tx.json(sealed)},
        hook_needs_setup = false, hook_revision = hook_revision + 1, hook_retry_at = null, updated_at = now() returning *`;
        if (!row) throw notFound("HR connection");
        await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "hr.hook_configured" });
        return view(row);
      });
      return { connection };
    },
  );
}

/** Registers the route that removes the webhook configuration. */
export function registerHookRemoval(app: FastifyInstance, ctx: HrRouteContext) {
  const { sql, admins } = ctx;
  app.delete("/v1/admin/hr/hook", admins, async (req) => {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id = ${req.user.tid} for update`;
      await assertHrAdmin(tx, req.user.sub);
      await tx`update hr_connections set hook_secrets = null, hook_company_id = null, hook_needs_setup = false,
        hook_revision = hook_revision + 1, hook_processed_seq = hook_requested_seq, hook_retry_at = null`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "hr.hook_removed" });
    });
    return { ok: true };
  });
}
