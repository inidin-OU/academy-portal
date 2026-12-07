/** Admin → Sales: the organisation's account at Viva for the marketplace, its view, the invitation and forgetting it. */
import type { FastifyInstance } from "fastify";
import type { VivaAccountView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { termsOf } from "../../../payments/marketplace.js";
import { refreshStatus, vivaOrganisation } from "../../../payments/marketplace-viva.js";
import { createConnectedAccount, createIsvAccount, VivaError } from "../../../payments/viva.js";
import { addressOf, kindOf, missingOf, ready } from "./common.js";
import type { VivaContext } from "./context.js";

/** The organisation's Viva account as Admin → Sales shows it; `fresh` reads its status from Viva first. */
function vivaAccountView(app: FastifyInstance, ctx: VivaContext) {
  const { sql, config, allowed, sellerOf, platformHas } = ctx;
  return async (tenantId: string, fresh = false): Promise<VivaAccountView> => {
    const [ok, terms, seller] = await Promise.all([allowed(tenantId), termsOf(sql, tenantId), sellerOf(tenantId)]);
    const kind = kindOf(terms.saleModel);
    let org = await vivaOrganisation(sql, tenantId);
    if (org && fresh && config.viva && platformHas(org.kind)) {
      await refreshStatus(sql, config.viva, config.cell.apiUrl, tenantId).catch((err: unknown) =>
        app.log.warn({ err, tenantId }, "viva account not read"),
      );
      org = await vivaOrganisation(sql, tenantId);
    }
    const missing = kind === "marketplace" ? missingOf(seller) : [];
    return {
      allowed: ok,
      platformReady: platformHas(kind),
      connected: !!org,
      kind: org?.kind ?? kind,
      kindMismatch: !!org && org.kind !== kind,
      accountId: org?.accountId ?? null,
      status: org?.status ?? null,
      ready: !!org && org.kind === kind && ready(org.status) && (kind === "marketplace" || !!org.sourceCode),
      sellerMissing: missing,
      saleModel: terms.saleModel,
      demo: config.viva ? !config.viva.live : false,
    };
  };
}

export function registerVivaAccountRoutes(app: FastifyInstance, ctx: VivaContext) {
  const { sql, config, admins, backUrl, allowed, sellerOf } = ctx;
  const view = vivaAccountView(app, ctx);

  app.get("/v1/admin/marketplace/viva", admins, async (req): Promise<VivaAccountView> => view(req.user.tid, true));

  /**
   * Viva's invitation for the organisation: on the first visit Academy opens its connected account
   * (resale, prefilled from the seller data) or its merchant account under the ISV (agency); later
   * visits get the same invitation.
   */
  app.post("/v1/admin/marketplace/viva/onboarding", admins, async (req): Promise<{ url: string }> => {
    const user = req.user;
    if (!(await allowed(user.tid)))
      throw new HttpError(409, "viva_not_allowed", "the platform doesn't sell or pay this organisation through Viva");
    const viva = config.viva;
    const kind = kindOf((await termsOf(sql, user.tid)).saleModel);
    if (!viva || !(kind === "isv" ? viva.isv : viva.marketplace))
      throw new HttpError(409, "viva_not_configured", "the platform has no Viva account for this sale model");
    const org = await vivaOrganisation(sql, user.tid);
    if (org && org.kind !== kind)
      throw new HttpError(409, "viva_kind", "the Viva account was opened for the other sale model: forget it first");
    if (org?.invitationUrl) return { url: org.invitationUrl };
    try {
      let invitation;
      if (kind === "marketplace") {
        const seller = await sellerOf(user.tid);
        const missing = missingOf(seller);
        if (missing.length || !seller)
          throw new HttpError(409, "viva_seller_data", `enter the seller data first: ${missing.join(", ")}`);
        invitation = await createConnectedAccount(viva, {
          email: user.email,
          returnUrl: backUrl(),
          legalName: seller.legalName,
          taxNumber: seller.vatNumber ?? seller.taxNumber,
          address: addressOf(seller),
          iban: seller.iban,
        });
      } else {
        invitation = await createIsvAccount(viva, { email: user.email, returnUrl: backUrl() });
      }
      await sql`insert into organisation_payments (tenant_id, viva_account_id, viva_account_kind, viva_invitation_url, viva_connected_at)
        values (${user.tid}, ${invitation.accountId}, ${kind}, ${invitation.redirectUrl}, now())
        on conflict (tenant_id) do update set viva_account_id = excluded.viva_account_id, viva_account_kind = excluded.viva_account_kind,
          viva_invitation_url = excluded.viva_invitation_url, viva_merchant_id = null, viva_source_code = null, viva_status = null, viva_connected_at = excluded.viva_connected_at`;
      await withTenant(sql, { tenantId: user.tid }, (tx) =>
        audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "marketplace.viva_connected",
          details: { accountId: invitation.accountId, kind },
        }),
      );
      return { url: invitation.redirectUrl };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      app.log.warn({ err }, "viva onboarding failed");
      if (err instanceof VivaError && err.status >= 400 && err.status < 500)
        throw new HttpError(422, "viva_refused", err.message);
      throw new HttpError(502, "payment_provider", "Viva could not be reached; try again");
    }
  });

  /** Forgets the organisation's Viva account in Academy (the account and its balance stay at Viva). */
  app.delete("/v1/admin/marketplace/viva", admins, async (req): Promise<VivaAccountView> => {
    const user = req.user;
    const org = await vivaOrganisation(sql, user.tid);
    if (!org) throw notFound("Viva account");
    await sql`update organisation_payments set viva_account_id = null, viva_account_kind = null, viva_invitation_url = null, viva_merchant_id = null,
      viva_source_code = null, viva_status = null, viva_connected_at = null where tenant_id = ${user.tid}`;
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "marketplace.viva_disconnected",
        details: { accountId: org.accountId },
      }),
    );
    return view(user.tid);
  });
}
