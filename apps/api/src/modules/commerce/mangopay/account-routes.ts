/**
 * Admin → Sales: the organisation's account at Mangopay, its view, opening it, the next step at Mangopay and
 * forgetting it. Only where the platform can run it for the organisation's sale model.
 */
import type { FastifyInstance } from "fastify";
import { ConnectMangopay, type MangopayAccountView, type SellerField } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { offeredProviders, routeOf, termsOf } from "../../../payments/marketplace.js";
import { openSeller } from "../../../payments/marketplace-sellers.js";
import {
  mangopayOrganisation,
  nextStep,
  payable,
  refreshStatus,
  verified,
} from "../../../payments/marketplace-mangopay.js";
import {
  createIdvSession,
  createLegalOwner,
  createRecipient,
  createWallet,
  enrollmentUrl,
  MangopayError,
  withReturn,
  type MangopayConfig,
} from "../../../payments/mangopay.js";
import { sellerNeeds, type MangopayContext } from "./common.js";

/** The helpers the account routes share: what is allowed, the seller data, the view, the provider's errors. */
function accountHelpers(app: FastifyInstance, ctx: MangopayContext) {
  const { sql, config, deps } = ctx;
  // Only where the platform can run it for the organisation's sale model (what can't be done isn't offered).
  const allowed = async (tenantId: string) =>
    (await routeOf(sql, tenantId)).allowed.marketplace &&
    (await offeredProviders(sql, config, tenantId)).includes("mangopay");
  const sellerOf = (tenantId: string) => withTenant(sql, { tenantId }, (tx) => openSeller(tx, tenantId, deps.keyring));
  const missingOf = (s: Awaited<ReturnType<typeof sellerOf>>, needs: SellerField[]): SellerField[] =>
    needs.filter((f) =>
      f === "legal_name"
        ? !s?.legalName
        : f === "address"
          ? !(s?.addressLine1 && s.postalCode && s.city)
          : f === "country"
            ? !s?.country
            : f === "registration_number"
              ? !s?.registrationNumber
              : f === "iban"
                ? !s?.iban
                : false,
    );
  const addressOf = (s: NonNullable<Awaited<ReturnType<typeof sellerOf>>>) => ({
    AddressLine1: s.addressLine1!,
    ...(s.addressLine2 ? { AddressLine2: s.addressLine2 } : {}),
    City: s.city!,
    PostalCode: s.postalCode!,
    Country: s.country!.toUpperCase(),
  });

  const view = async (tenantId: string, fresh = false): Promise<MangopayAccountView> => {
    const [ok, terms, seller] = await Promise.all([allowed(tenantId), termsOf(sql, tenantId), sellerOf(tenantId)]);
    let org = await mangopayOrganisation(sql, tenantId);
    if (org && fresh && config.mangopay) {
      const status = await refreshStatus(sql, config.mangopay, tenantId).catch((err: unknown) => {
        app.log.warn({ err, tenantId }, "mangopay account not read");
        return org!.status;
      });
      org = { ...org, status };
    }
    return {
      allowed: ok,
      platformReady: !!config.mangopay,
      connected: !!org,
      status: org?.status ?? null,
      next: nextStep(org),
      ready: { payments: verified(org?.status), payouts: payable(org?.status) },
      sellerMissing: missingOf(seller, [...sellerNeeds("ORGANIZATION"), "iban"]),
      saleModel: terms.saleModel,
    };
  };
  const ready = async (tenantId: string): Promise<MangopayConfig> => {
    if (!(await allowed(tenantId)))
      throw new HttpError(
        409,
        "mangopay_not_allowed",
        "the platform doesn't sell or pay this organisation through Mangopay",
      );
    if (!config.mangopay) throw new HttpError(409, "mangopay_not_configured", "the platform has no Mangopay account");
    return config.mangopay;
  };
  const providerError = (err: unknown): never => {
    app.log.warn({ err }, "mangopay account step failed");
    if (err instanceof MangopayError && err.status >= 400 && err.status < 500)
      throw new HttpError(422, "mangopay_refused", err.message);
    throw new HttpError(502, "payment_provider", "Mangopay could not be reached; try again");
  };
  return { sellerOf, missingOf, addressOf, view, ready, providerError };
}

type Helpers = ReturnType<typeof accountHelpers>;

/** The account's view, and opening it at Mangopay. */
function registerViewAndConnect(app: FastifyInstance, ctx: MangopayContext, h: Helpers) {
  const { sql, admins, backUrl } = ctx;
  const { sellerOf, missingOf, addressOf, view, ready, providerError } = h;

  app.get("/v1/admin/marketplace/mangopay", admins, async (req): Promise<MangopayAccountView> =>
    view(req.user.tid, true),
  );

  /**
   * Opens the organisation's account at Mangopay: a legal user from the seller data and the
   * representative given here (passed on, not kept), and its wallet. Returns Mangopay's page
   * where the representative authenticates (the link lasts ten minutes).
   */
  app.post(
    "/v1/admin/marketplace/mangopay/connect",
    admins,
    async (req): Promise<{ url: string | null; account: MangopayAccountView }> => {
      const user = req.user;
      const mangopay = await ready(user.tid);
      const body = parseBody(ConnectMangopay, req.body);
      if (await mangopayOrganisation(sql, user.tid))
        throw new HttpError(409, "mangopay_connected", "the organisation already has its account at Mangopay");
      const seller = await sellerOf(user.tid);
      const missing = missingOf(seller, sellerNeeds(body.legalPersonType));
      if (missing.length || !seller)
        throw new HttpError(409, "mangopay_seller_data", `enter the seller data first: ${missing.join(", ")}`);
      const r = body.representative;
      let created;
      try {
        created = await createLegalOwner(mangopay, {
          name: seller.legalName!,
          legalPersonType: body.legalPersonType,
          email: r.email,
          companyNumber: seller.registrationNumber,
          address: addressOf(seller),
          representative: { ...r, birthday: Math.floor(Date.parse(`${r.birthday}T00:00:00Z`) / 1000) },
          tag: `academy-tenant:${user.tid}`,
        });
      } catch (err) {
        return providerError(err);
      }
      const walletId = await createWallet(mangopay, {
        ownerId: created.id,
        currency: "EUR",
        description: "Academy marketplace",
        tag: `academy-tenant:${user.tid}`,
      }).catch(providerError);
      const status = {
        userStatus: created.userStatus,
        kycLevel: created.kycLevel,
        verification: null,
        verificationId: null,
        recipient: null,
        checkedAt: new Date().toISOString(),
      };
      await sql`insert into organisation_payments (tenant_id, mangopay_user_id, mangopay_wallet_id, mangopay_status, mangopay_connected_at)
      values (${user.tid}, ${created.id}, ${walletId}, ${sql.json(status)}, now())
      on conflict (tenant_id) do update set mangopay_user_id = excluded.mangopay_user_id, mangopay_wallet_id = excluded.mangopay_wallet_id,
        mangopay_recipient_id = null, mangopay_status = excluded.mangopay_status, mangopay_connected_at = excluded.mangopay_connected_at`;
      await withTenant(sql, { tenantId: user.tid }, (tx) =>
        audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "marketplace.mangopay_connected",
          details: { userId: created.id },
        }),
      );
      return {
        url: created.pendingUrl ? withReturn(created.pendingUrl, backUrl()) : null,
        account: await view(user.tid),
      };
    },
  );
}

/** The next step at Mangopay, and forgetting the account in Academy. */
function registerNextAndForget(app: FastifyInstance, ctx: MangopayContext, h: Helpers) {
  const { sql, admins, backUrl } = ctx;
  const { sellerOf, missingOf, addressOf, view, ready, providerError } = h;

  /**
   * The next step at Mangopay, as a link to its page: authenticate again, verify the business
   * (Mangopay's hosted verification), or confirm the bank account as payout recipient.
   */
  app.post(
    "/v1/admin/marketplace/mangopay/next",
    admins,
    async (req): Promise<{ url: string | null; account: MangopayAccountView }> => {
      const user = req.user;
      const mangopay = await ready(user.tid);
      await refreshStatus(sql, mangopay, user.tid).catch((err: unknown) =>
        app.log.warn({ err }, "mangopay account not read"),
      );
      const org = await mangopayOrganisation(sql, user.tid);
      const step = nextStep(org);
      if (!org || step === "connect")
        throw new HttpError(409, "mangopay_not_connected", "open the organisation's account at Mangopay first");
      let url: string | null = null;
      try {
        if (step === "authenticate") url = withReturn(await enrollmentUrl(mangopay, org.userId), backUrl());
        else if (step === "verify") {
          const session = await createIdvSession(mangopay, org.userId, {
            returnUrl: backUrl(),
            locale: req.headers["accept-language"]?.slice(0, 2) ?? null,
            tag: `academy-tenant:${user.tid}`,
          });
          await sql`update organisation_payments set mangopay_status = mangopay_status || ${sql.json({ verificationId: session.id, verification: session.status })} where tenant_id = ${user.tid}`;
          url = session.hostedUrl;
        } else if (step === "recipient") {
          const seller = await sellerOf(user.tid);
          const missing = missingOf(seller, [...sellerNeeds("ORGANIZATION"), "iban"]);
          if (missing.length || !seller)
            throw new HttpError(409, "mangopay_seller_data", `enter the seller data first: ${missing.join(", ")}`);
          const recipient = await createRecipient(mangopay, org.userId, {
            name: seller.legalName!,
            iban: seller.iban!,
            currency: "EUR",
            country: seller.country!.toUpperCase(),
            address: addressOf(seller),
            tag: `academy-tenant:${user.tid}`,
          });
          await sql`update organisation_payments set mangopay_recipient_id = ${recipient.id},
          mangopay_status = mangopay_status || ${sql.json({ recipient: recipient.status })} where tenant_id = ${user.tid}`;
          url = recipient.pendingUrl ? withReturn(recipient.pendingUrl, backUrl()) : null;
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        return providerError(err);
      }
      return { url, account: await view(user.tid) };
    },
  );

  /** Forgets the organisation's Mangopay account in Academy (it stays at Mangopay with what is in its wallet). */
  app.delete("/v1/admin/marketplace/mangopay", admins, async (req): Promise<MangopayAccountView> => {
    const user = req.user;
    const org = await mangopayOrganisation(sql, user.tid);
    if (!org) throw notFound("Mangopay account");
    await sql`update organisation_payments set mangopay_user_id = null, mangopay_wallet_id = null, mangopay_recipient_id = null, mangopay_status = null,
      mangopay_connected_at = null where tenant_id = ${user.tid}`;
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "marketplace.mangopay_disconnected",
        details: { userId: org.userId },
      }),
    );
    return view(user.tid);
  });
}

/** Admin → Sales: the organisation's account at Mangopay, its routes in this order. */
export function registerMangopayAccountRoutes(app: FastifyInstance, ctx: MangopayContext) {
  const h = accountHelpers(app, ctx);
  registerViewAndConnect(app, ctx, h);
  registerNextAndForget(app, ctx, h);
}
