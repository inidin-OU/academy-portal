/**
 * Paying with Adyen: which way an order can be paid (the marketplace or the organisation's own account)
 * and opening Adyen's payment link for it. The course, live and mentoring checkouts call these.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { commissionOf, marketplaceSettings, routeOf, termsOf } from "../../../payments/marketplace.js";
import { adyenOrganisation } from "../../../payments/marketplace-adyen.js";
import { ownProviderOf } from "../../../payments/own-providers.js";
import { AdyenError, createPaymentLink, type Split } from "../../../payments/adyen.js";
import { ownAccountReady, type AdyenPick, type OwnAdyenPick } from "./common.js";
import type { AdyenContext } from "./context.js";

/** A marketplace payment through Adyen: whether it can be taken, the commission, and the payment link. */
export function adyenCheckout(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, config } = ctx;

  /**
   * Whether Adyen can take the organisation's marketplace payments: with Academy invoicing, in
   * euros, with resale at once, with agency once split payments reach its balance account. The
   * organisation's choice and the platform's order are decided by the caller.
   */
  async function candidate(tenantId: string, currency: string): Promise<AdyenPick | null> {
    if (!config.adyen || currency.toUpperCase() !== "EUR") return null;
    const [r, m] = await Promise.all([routeOf(sql, tenantId), marketplaceSettings(sql)]);
    if (r.route !== "marketplace" || m.payouts.invoicing !== "academy") return null;
    const terms = await termsOf(sql, tenantId);
    if (!terms.providers.includes("adyen")) return null;
    if (terms.saleModel === "resale") return { saleModel: "resale", terms, balanceAccountId: null };
    const org = await adyenOrganisation(sql, tenantId);
    return org?.status?.payments ? { saleModel: "agency", terms, balanceAccountId: org.balanceAccountId } : null;
  }

  /** The commission of an agency payment, fixed with the payment (the split is made then); null with resale. */
  const commissionFor = (p: AdyenPick, amountCents: number) =>
    p.saleModel === "agency" ? Math.min(amountCents, commissionOf(amountCents, p.terms)) : null;

  /** Opens the payment link for a stored order; returns where to send the buyer. */
  async function checkout(
    p: AdyenPick,
    input: {
      tenantId: string;
      order: { id: string; amountCents: number; currency: string; title: string };
      buyer: { email: string; locale: string | null };
      successUrl: string;
      commissionCents: number | null;
    },
  ): Promise<string> {
    const adyen = config.adyen!;
    const { order } = input;
    let splits: Split[] | undefined, chargebacks: Parameters<typeof createPaymentLink>[1]["chargebacks"];
    if (p.saleModel === "agency" && p.balanceAccountId) {
      const m = await marketplaceSettings(sql);
      const commission = input.commissionCents ?? 0;
      const currency = order.currency.toUpperCase();
      splits = [
        {
          type: "BalanceAccount",
          account: p.balanceAccountId,
          amount: { value: order.amountCents - commission, currency },
          reference: `${order.id}-share`,
          description: "Share",
        },
        ...(commission > 0
          ? [
              {
                type: "Commission" as const,
                amount: { value: commission, currency },
                reference: `${order.id}-commission`,
                description: "Commission",
              },
            ]
          : []),
        // Adyen's fees go to the platform unless the organisation bears the providers' fees.
        ...(m.payouts.commission.providerFeesBy === "organisation"
          ? [{ type: "PaymentFee" as const, account: p.balanceAccountId, reference: `${order.id}-fees` }]
          : []),
      ];
      // Chargebacks are the platform's at Adyen unless the organisation bears disputes.
      if (m.payouts.disputeCostsBy === "organisation")
        chargebacks = {
          behavior: "deductFromOneBalanceAccount",
          targetAccount: p.balanceAccountId,
          costAllocationAccount: p.balanceAccountId,
        };
    }
    try {
      const link = await createPaymentLink(adyen, {
        orderId: order.id,
        tenantId: input.tenantId,
        amountCents: order.amountCents,
        currency: order.currency,
        description: order.title,
        returnUrl: input.successUrl,
        email: input.buyer.email,
        locale: input.buyer.locale,
        ...(splits ? { splits } : {}),
        ...(chargebacks ? { chargebacks } : {}),
        klarna: (await marketplaceSettings(sql)).payouts.klarna.includes("adyen"),
      });
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set adyen_payment_link_id = ${link.id} where id = ${order.id}`,
      );
      return link.url;
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "adyen payment link failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof AdyenError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { candidate, commissionFor, checkout };
}

/**
 * A payment on the organisation's own Adyen account (ADR 0273): whether it is ready, the pick, and the payment link.
 */
export function ownAdyenCheckout(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, ownOf, allowedOwn } = ctx;

  async function ownReady(tenantId: string): Promise<boolean> {
    return (await allowedOwn(tenantId)) && ownAccountReady(await ownOf(tenantId));
  }
  /** How a new order on the organisation's own account is paid with Adyen: where it sells there with Adyen and can. */
  async function ownPick(tenantId: string): Promise<OwnAdyenPick | null> {
    const [r, provider] = await Promise.all([routeOf(sql, tenantId), ownProviderOf(sql, tenantId)]);
    if (r.route !== "own" || provider !== "adyen") return null;
    const a = await ownOf(tenantId);
    return ownAccountReady(a) ? { tenantId, account: a!.account, klarna: a!.klarna } : null;
  }

  /**
   * Opens the payment link on the organisation's own merchant account for a stored order: no splits, nothing withheld.
   */
  async function ownCheckout(
    p: OwnAdyenPick,
    input: {
      order: { id: string; amountCents: number; currency: string; title: string };
      buyer: { email: string; locale: string | null };
      successUrl: string;
    },
  ): Promise<string> {
    const { order } = input;
    try {
      const link = await createPaymentLink(p.account, {
        orderId: order.id,
        tenantId: p.tenantId,
        amountCents: order.amountCents,
        currency: order.currency,
        description: order.title,
        returnUrl: input.successUrl,
        email: input.buyer.email,
        locale: input.buyer.locale,
        klarna: p.klarna,
      });
      await withTenant(
        sql,
        { tenantId: p.tenantId },
        (tx) => tx`update orders set adyen_payment_link_id = ${link.id} where id = ${order.id}`,
      );
      return link.url;
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: p.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "adyen payment link on the organisation's own account failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof AdyenError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { ownReady, ownPick, ownCheckout };
}
