/** Admin → Sales → Payments: the organisation's own Viva account (ADR 0271). Credentials only here, never through MCP. */
import type { FastifyInstance } from "fastify";
import { OwnVivaOptionsRequest, SaveOwnViva, type OwnVivaView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { ACADEMY_SOURCE } from "../../../payments/marketplace-viva.js";
import { ownVivaUrls, saveOwnViva } from "../../../payments/own-viva.js";
import { checkMerchant, createMerchantSource, VivaError, type VivaMerchant } from "../../../payments/viva.js";
import { OWN_WEBHOOK_EVENTS, ownAccountReady } from "./common.js";
import type { VivaContext } from "./context.js";

/** The organisation's own Viva account as Admin → Sales → Payments shows it. */
function ownVivaView(ctx: VivaContext) {
  const { allowedOwn, ownOf, ownWebhookUrl } = ctx;
  return async (tenantId: string): Promise<OwnVivaView> => {
    const [ok, a] = await Promise.all([allowedOwn(tenantId), ownOf(tenantId)]);
    return {
      allowed: ok,
      connected: !!a,
      live: a?.live ?? null,
      merchantId: a?.merchant.merchantId ?? null,
      clientId: a?.merchant.clientId ?? null,
      keyHint: a?.keyHint ?? null,
      checkedAt: a?.checkedAt.toISOString() ?? null,
      sourceReady: !!a?.sourceCode,
      webhookUrl: ownWebhookUrl(tenantId),
      webhookEvents: OWN_WEBHOOK_EVENTS,
      webhookCheckedAt: a?.webhookCheckedAt?.toISOString() ?? null,
      klarna: a?.klarna ?? false,
      ready: ok && ownAccountReady(a),
    };
  };
}

export function registerOwnVivaAccountRoutes(app: FastifyInstance, ctx: VivaContext) {
  const { deps, sql, config, admins, allowedOwn } = ctx;
  const ownView = ownVivaView(ctx);

  app.get("/v1/admin/payments/viva", admins, async (req): Promise<OwnVivaView> => ownView(req.user.tid));

  /**
   * Its credentials, checked with Viva before they are stored; then Academy opens its payment source
   * in the account, with the return addresses of this organisation.
   */
  app.put("/v1/admin/payments/viva", admins, async (req): Promise<OwnVivaView> => {
    const input = parseBody(SaveOwnViva, req.body);
    const user = req.user;
    if (!(await allowedOwn(user.tid)))
      throw new HttpError(
        409,
        "own_not_allowed",
        "the platform doesn't let this organisation sell with its own account",
      );
    const merchant: VivaMerchant = {
      merchantId: input.merchantId,
      apiKey: input.apiKey,
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      urls: ownVivaUrls(config, input.live),
    };
    try {
      const refused = await checkMerchant(merchant);
      if (refused) {
        throw new HttpError(
          422,
          "viva_credentials",
          refused === "client"
            ? "Viva refused the Smart Checkout client's id or secret"
            : "Viva refused the merchant id or API key",
        );
      }
      const api = new URL(config.cell.apiUrl);
      const base = `${api.pathname.replace(/\/$/, "")}/v1/payments/viva/own/${user.tid}`;
      await createMerchantSource(merchant, {
        sourceCode: ACADEMY_SOURCE,
        domain: api.host,
        pathSuccess: `${base}/return`,
        pathFail: `${base}/failed`,
      });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      app.log.warn({ err }, "viva own account not checked");
      if (err instanceof VivaError && err.status >= 400 && err.status < 500)
        throw new HttpError(422, "viva_refused", err.message);
      throw new HttpError(502, "payment_provider", "Viva could not be reached; try again");
    }
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await saveOwnViva(tx, user.tid, deps.keyring, { ...input, sourceCode: ACADEMY_SOURCE, updatedBy: user.sub });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "payments.viva_connected",
        details: { merchantId: input.merchantId, live: input.live },
      });
    });
    return ownView(user.tid);
  });

  /** Klarna on its own Viva account: the organisation turned it on at Viva and says so. */
  app.put("/v1/admin/payments/viva/options", admins, async (req): Promise<OwnVivaView> => {
    const { klarna } = parseBody(OwnVivaOptionsRequest, req.body);
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) =>
        tx`update organisation_viva set klarna = ${klarna}, updated_by = ${user.sub}, updated_at = now() where tenant_id = ${user.tid}`,
    );
    if (rows.count === 0) throw notFound("Viva account");
    return ownView(user.tid);
  });

  /** Forgets the account in Academy (it stays at Viva); the organisation sells with Stripe again. */
  app.delete("/v1/admin/payments/viva", admins, async (req): Promise<OwnVivaView> => {
    const user = req.user;
    const rows = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const r = await tx`delete from organisation_viva where tenant_id = ${user.tid}`;
      if (r.count > 0) await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "payments.viva_disconnected" });
      return r;
    });
    if (rows.count === 0) throw notFound("Viva account");
    await sql`update organisation_payments set own_provider = 'stripe' where tenant_id = ${user.tid} and own_provider = 'viva'`;
    return ownView(user.tid);
  });
}
