/**
 * Admin → Sales → Payments: the organisation's own Adyen account (ADR 0273). Credentials only here, never through MCP.
 */
import type { FastifyInstance } from "fastify";
import { OwnAdyenOptionsRequest, SaveOwnAdyen, type OwnAdyenView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { ownAdyenCheckout, saveOwnAdyen } from "../../../payments/own-adyen.js";
import { AdyenError, checkMerchantAccount } from "../../../payments/adyen.js";
import { OWN_WEBHOOK_EVENTS, ownAccountReady } from "./common.js";
import type { AdyenContext } from "./context.js";

/** The organisation's own Adyen account as Admin → Sales → Payments shows it. */
function ownAdyenView(ctx: AdyenContext) {
  const { allowedOwn, ownOf, ownWebhookUrl } = ctx;
  return async (tenantId: string): Promise<OwnAdyenView> => {
    const [ok, a] = await Promise.all([allowedOwn(tenantId), ownOf(tenantId)]);
    return {
      allowed: ok,
      connected: !!a,
      live: a?.live ?? null,
      livePrefix: a?.livePrefix ?? null,
      merchantAccount: a?.account.merchantAccount ?? null,
      keyHint: a?.keyHint ?? null,
      checkedAt: a?.checkedAt.toISOString() ?? null,
      webhookUrl: ownWebhookUrl(tenantId),
      webhookEvents: OWN_WEBHOOK_EVENTS,
      webhookCheckedAt: a?.webhookCheckedAt?.toISOString() ?? null,
      klarna: a?.klarna ?? false,
      ready: ok && ownAccountReady(a),
    };
  };
}

/** The own account's routes in Admin → Sales → Payments: its view, its credentials, Klarna, and forgetting it. */
export function registerOwnAdyenAccountRoutes(app: FastifyInstance, ctx: AdyenContext) {
  const { deps, sql, config, admins, allowedOwn } = ctx;
  const ownView = ownAdyenView(ctx);

  app.get("/v1/admin/payments/adyen", admins, async (req): Promise<OwnAdyenView> => ownView(req.user.tid));

  /**
   * Its credentials: the key is checked with Adyen (it lists the merchant account's payment methods) before they are
   * stored.
   */
  app.put("/v1/admin/payments/adyen", admins, async (req): Promise<OwnAdyenView> => {
    const input = parseBody(SaveOwnAdyen, req.body);
    const user = req.user;
    if (!(await allowedOwn(user.tid)))
      throw new HttpError(
        409,
        "own_not_allowed",
        "the platform doesn't let this organisation sell with its own account",
      );
    try {
      const refused = await checkMerchantAccount(ownAdyenCheckout(config, input));
      if (refused)
        throw new HttpError(
          422,
          "adyen_credentials",
          refused === "key" ? "Adyen refused the API key" : "the API key has no access to this merchant account",
        );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      app.log.warn({ err }, "adyen own account not checked");
      if (err instanceof AdyenError && err.status >= 400 && err.status < 500)
        throw new HttpError(422, "adyen_refused", err.message);
      throw new HttpError(
        502,
        "payment_provider",
        "Adyen could not be reached; check the live URL prefix, or try again",
      );
    }
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await saveOwnAdyen(tx, user.tid, deps.keyring, { ...input, updatedBy: user.sub });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "payments.adyen_connected",
        details: { merchantAccount: input.merchantAccount, live: input.live },
      });
    });
    return ownView(user.tid);
  });

  /** Klarna on its own Adyen account: the organisation turned it on at Adyen and says so. */
  app.put("/v1/admin/payments/adyen/options", admins, async (req): Promise<OwnAdyenView> => {
    const { klarna } = parseBody(OwnAdyenOptionsRequest, req.body);
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) =>
        tx`update organisation_adyen set klarna = ${klarna}, updated_by = ${user.sub}, updated_at = now() where tenant_id = ${user.tid}`,
    );
    if (rows.count === 0) throw notFound("Adyen account");
    return ownView(user.tid);
  });

  /** Forgets the account in Academy (it stays at Adyen); the organisation sells with Stripe again. */
  app.delete("/v1/admin/payments/adyen", admins, async (req): Promise<OwnAdyenView> => {
    const user = req.user;
    const rows = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const r = await tx`delete from organisation_adyen where tenant_id = ${user.tid}`;
      if (r.count > 0)
        await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "payments.adyen_disconnected" });
      return r;
    });
    if (rows.count === 0) throw notFound("Adyen account");
    await sql`update organisation_payments set own_provider = 'stripe' where tenant_id = ${user.tid} and own_provider = 'adyen'`;
    return ownView(user.tid);
  });
}
