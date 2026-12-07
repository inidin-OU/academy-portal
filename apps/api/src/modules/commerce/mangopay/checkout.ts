/**
 * Paying with Mangopay: whether it can take an organisation's marketplace payments and opening the pay-in
 * for a stored order. The course, live and mentoring checkouts call these.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { marketplaceSettings, routeOf, termsOf } from "../../../payments/marketplace.js";
import { mangopayOrganisation, payerOf, verified } from "../../../payments/marketplace-mangopay.js";
import { createKlarnaPayin, createWebPayin, MangopayError } from "../../../payments/mangopay.js";
import type { MangopayCheckoutInput, MangopayContext, MangopayPick } from "./common.js";

/** A marketplace payment through Mangopay: whether it can be taken, and the pay-in. */
export function mangopayCheckout(app: FastifyInstance, ctx: MangopayContext) {
  const { sql, config } = ctx;

  /**
   * Whether Mangopay can take the organisation's marketplace payments: with Academy invoicing,
   * in euros, with resale at once, with agency once the organisation is verified (it is named as
   * the payment's beneficiary). The organisation's choice and the platform's order are decided by the caller.
   */
  async function candidate(tenantId: string, currency: string): Promise<MangopayPick | null> {
    if (!config.mangopay || currency.toUpperCase() !== "EUR") return null;
    const [r, m] = await Promise.all([routeOf(sql, tenantId), marketplaceSettings(sql)]);
    if (r.route !== "marketplace" || m.payouts.invoicing !== "academy") return null;
    const terms = await termsOf(sql, tenantId);
    if (!terms.providers.includes("mangopay")) return null;
    const org = await mangopayOrganisation(sql, tenantId);
    const ok = verified(org?.status);
    if (terms.saleModel === "agency" && !ok) return null;
    return { saleModel: terms.saleModel, terms, beneficiaryId: ok ? org!.userId : null };
  }

  /** Opens the Mangopay pay-in for a stored order; returns where to send the buyer. */
  async function checkout(p: MangopayPick, input: MangopayCheckoutInput): Promise<string> {
    const mangopay = config.mangopay!;
    const { order } = input;
    try {
      const [u] = await sql<{ name: string | null }[]>`select name from users where id = ${input.buyer.id}`;
      const payer = await payerOf(
        sql,
        mangopay,
        { id: input.buyer.id, email: input.buyer.email, name: u?.name ?? null },
        order.currency,
      );
      const base = {
        authorId: payer.payerId,
        walletId: payer.walletId,
        amountCents: order.amountCents,
        currency: order.currency,
        returnUrl: input.successUrl,
        locale: input.buyer.locale,
        tag: `academy-order:${order.id}`,
        beneficiaryId: p.beneficiaryId,
      };
      const payin = input.klarna
        ? await createKlarnaPayin(mangopay, {
            ...base,
            orderId: order.id,
            title: input.klarna.title,
            email: input.buyer.email,
            payer: input.klarna.payer,
          })
        : await createWebPayin(mangopay, base);
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`
        update orders set mangopay_payin_id = ${payin.id}, mangopay_payer_id = ${payer.payerId}, mangopay_wallet_id = ${payer.walletId} where id = ${order.id}`,
      );
      return payin.redirectUrl;
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "mangopay pay-in failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof MangopayError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { candidate, checkout };
}
