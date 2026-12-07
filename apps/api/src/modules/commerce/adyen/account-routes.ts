/**
 * Admin → Sales: the organisation's account holder at Adyen for the marketplace, its view, the onboarding and
 * forgetting it.
 */
import type { FastifyInstance } from "fastify";
import type { AdyenAccountView } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { termsOf } from "../../../payments/marketplace.js";
import { adyenOrganisation, refreshStatus } from "../../../payments/marketplace-adyen.js";
import {
  AdyenError,
  createAccountHolder,
  createBalanceAccount,
  createLegalEntity,
  onboardingLink,
} from "../../../payments/adyen.js";
import { missingOf } from "./common.js";
import type { AdyenContext } from "./context.js";

/** The organisation's Adyen account as Admin → Sales shows it; `fresh` reads its status from Adyen first. */
function adyenAccountView(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, config, allowed, sellerOf } = ctx;
  return async (tenantId: string, fresh = false): Promise<AdyenAccountView> => {
    const [ok, terms, seller] = await Promise.all([allowed(tenantId), termsOf(sql, tenantId), sellerOf(tenantId)]);
    const org = await adyenOrganisation(sql, tenantId);
    let status = org?.status ?? null;
    if (org && fresh && config.adyen) {
      status = await refreshStatus(sql, config.adyen, tenantId).catch((err: unknown) => {
        app.log.warn({ err, tenantId }, "adyen account holder not read");
        return status;
      });
    }
    return {
      allowed: ok,
      platformReady: !!config.adyen,
      connected: !!org,
      status,
      sellerMissing: missingOf(seller),
      saleModel: terms.saleModel,
    };
  };
}

/** The account holder's routes in Admin → Sales: its view, Adyen's hosted onboarding, and forgetting it. */
export function registerAdyenAccountRoutes(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, config, admins, backUrl, allowed, sellerOf } = ctx;
  const view = adyenAccountView(app, ctx);

  app.get("/v1/admin/marketplace/adyen", admins, async (req): Promise<AdyenAccountView> => view(req.user.tid, true));

  /**
   * Adyen's hosted onboarding for the organisation: on the first visit Academy opens its legal
   * entity (from the seller data), account holder and balance account; each visit gets a fresh link.
   */
  app.post("/v1/admin/marketplace/adyen/onboarding", admins, async (req): Promise<{ url: string }> => {
    const user = req.user;
    if (!(await allowed(user.tid)))
      throw new HttpError(409, "adyen_not_allowed", "the platform doesn't sell or pay this organisation through Adyen");
    const adyen = config.adyen;
    if (!adyen) throw new HttpError(409, "adyen_not_configured", "the platform has no Adyen account");
    try {
      let org = await adyenOrganisation(sql, user.tid);
      if (!org) {
        const seller = await sellerOf(user.tid);
        const missing = missingOf(seller);
        if (missing.length || !seller)
          throw new HttpError(409, "adyen_seller_data", `enter the seller data first: ${missing.join(", ")}`);
        const reference = `academy-${user.tid}`;
        const legalEntityId = await createLegalEntity(adyen, {
          legalName: seller.legalName!,
          country: seller.country!.toUpperCase(),
          street: [seller.addressLine1, seller.addressLine2].filter(Boolean).join(", ") || null,
          postalCode: seller.postalCode,
          city: seller.city,
          registrationNumber: seller.registrationNumber,
          vatNumber: seller.vatNumber,
          reference,
        });
        const accountHolderId = await createAccountHolder(adyen, {
          legalEntityId,
          reference,
          description: seller.legalName!,
        });
        const balanceAccountId = await createBalanceAccount(adyen, {
          accountHolderId,
          currency: "EUR",
          reference,
          description: `${seller.legalName} (marketplace)`,
        });
        await sql`insert into organisation_payments (tenant_id, adyen_legal_entity_id, adyen_account_holder_id, adyen_balance_account_id, adyen_connected_at)
          values (${user.tid}, ${legalEntityId}, ${accountHolderId}, ${balanceAccountId}, now())
          on conflict (tenant_id) do update set adyen_legal_entity_id = excluded.adyen_legal_entity_id, adyen_account_holder_id = excluded.adyen_account_holder_id,
            adyen_balance_account_id = excluded.adyen_balance_account_id, adyen_status = null, adyen_connected_at = excluded.adyen_connected_at`;
        await withTenant(sql, { tenantId: user.tid }, (tx) =>
          audit(tx, {
            tenantId: user.tid,
            actorId: user.sub,
            action: "marketplace.adyen_connected",
            details: { accountHolderId },
          }),
        );
        org = (await adyenOrganisation(sql, user.tid))!;
      }
      return {
        url: await onboardingLink(adyen, org.legalEntityId, {
          redirectUrl: backUrl(),
          locale: req.headers["accept-language"]?.slice(0, 2) ?? null,
        }),
      };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      app.log.warn({ err }, "adyen onboarding failed");
      if (err instanceof AdyenError && err.status >= 400 && err.status < 500)
        throw new HttpError(422, "adyen_refused", err.message);
      throw new HttpError(502, "payment_provider", "Adyen could not be reached; try again");
    }
  });

  /** Forgets the organisation's Adyen account in Academy (its account holder and balance stay at Adyen). */
  app.delete("/v1/admin/marketplace/adyen", admins, async (req): Promise<AdyenAccountView> => {
    const user = req.user;
    const org = await adyenOrganisation(sql, user.tid);
    if (!org) throw notFound("Adyen account");
    await sql`update organisation_payments set adyen_legal_entity_id = null, adyen_account_holder_id = null, adyen_balance_account_id = null, adyen_status = null,
      adyen_connected_at = null where tenant_id = ${user.tid}`;
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "marketplace.adyen_disconnected",
        details: { accountHolderId: org.accountHolderId },
      }),
    );
    return view(user.tid);
  });
}
