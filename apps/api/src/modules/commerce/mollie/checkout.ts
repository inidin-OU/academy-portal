/**
 * Paying with Mollie in the marketplace: whether it can take an organisation's payments, the application
 * fee, and opening the payment for a stored order. The course, live and mentoring checkouts call these.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { commissionOf, marketplaceSettings, routeOf, termsOf } from "../../../payments/marketplace.js";
import { accessTokenOf, mollieOrganisation } from "../../../payments/marketplace-mollie.js";
import { createPayment, maxApplicationFee, MollieError } from "../../../payments/mollie.js";
import type { CheckoutInput, MollieContext, MolliePick } from "./common.js";

/** A payment through Mollie: whether it can be taken in the marketplace, its fee, and the payment. */
export function mollieCheckout(app: FastifyInstance, ctx: MollieContext) {
  const { deps, sql, config, appReady } = ctx;

  /**
   * Whether Mollie can take the organisation's marketplace payments: with Academy invoicing, with
   * resale at once, with agency once its connected account takes payments. The organisation's
   * choice and the platform's order are decided by the caller.
   */
  async function candidate(tenantId: string): Promise<Exclude<MolliePick, { saleModel: "own" }> | null> {
    if (!config.mollie) return null;
    const [r, m] = await Promise.all([routeOf(sql, tenantId), marketplaceSettings(sql)]);
    if (r.route !== "marketplace" || m.payouts.invoicing !== "academy") return null;
    const terms = await termsOf(sql, tenantId);
    if (!terms.providers.includes("mollie")) return null;
    const org = terms.saleModel === "agency" ? await mollieOrganisation(sql, tenantId) : null;
    const ready = terms.saleModel === "resale" || (appReady() && !!org?.profileId && !!org.status?.payments);
    if (!ready) return null;
    return terms.saleModel === "agency"
      ? { saleModel: "agency", terms, organizationId: org!.organizationId, profileId: org!.profileId! }
      : { saleModel: "resale", terms };
  }

  /**
   * The application fee of an agency payment: the commission, at most what Mollie allows on the
   * amount (the limit is taken then, and the commission booked is what Mollie took).
   */
  function feeOf(p: MolliePick, amountCents: number): number | null {
    if (p.saleModel !== "agency") return null;
    const wanted = commissionOf(amountCents, p.terms);
    const fee = Math.min(wanted, maxApplicationFee(amountCents));
    if (fee < wanted)
      app.log.warn({ wanted, fee }, "commission above Mollie's application fee limit: the limit is taken");
    return fee;
  }

  /** Opens the Mollie payment for an order stored with `feeOf`'s fee; returns where to send the buyer. */
  async function checkout(p: MolliePick, input: CheckoutInput & { feeCents: number | null }): Promise<string> {
    const mollie = config.mollie!;
    const { order } = input;
    // On the organisation's account (agency, or its own): its token and profile.
    const agency = p.saleModel !== "resale";
    const fee = input.feeCents;
    try {
      const token = agency ? await accessTokenOf(deps, input.tenantId) : mollie.apiKey;
      const payment = await createPayment(mollie, token, {
        amountCents: order.amountCents,
        currency: order.currency,
        description: order.title,
        redirectUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        webhookUrl: `${config.cell.apiUrl}/v1/payments/mollie/webhook/${order.id}`,
        orderId: order.id,
        tenantId: input.tenantId,
        locale: input.buyer.locale,
        ...(agency
          ? { profileId: p.profileId, testmode: mollie.testmode, ...(fee ? { applicationFeeCents: fee } : {}) }
          : {}),
        ...(input.klarna ? { klarna: { ...input.klarna, email: input.buyer.email } } : {}),
      });
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set mollie_payment_id = ${payment.id} where id = ${order.id}`,
      );
      return payment.checkoutUrl;
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "mollie payment failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof MollieError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { candidate, feeOf, checkout };
}
