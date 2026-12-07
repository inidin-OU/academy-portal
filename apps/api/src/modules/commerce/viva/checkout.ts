/**
 * Paying with Viva: which way an order can be paid (the marketplace or the organisation's own account)
 * and opening Viva's payment order for it. The course, live and mentoring checkouts call these.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { commissionOf, marketplaceSettings, routeOf, termsOf } from "../../../payments/marketplace.js";
import { vivaOrganisation } from "../../../payments/marketplace-viva.js";
import { ownProviderOf } from "../../../payments/own-providers.js";
import { checkoutUrl, createIsvOrder, createMerchantOrder, createOrder, VivaError } from "../../../payments/viva.js";
import { ownAccountReady, ready, type OwnVivaPick, type VivaPick } from "./common.js";
import type { VivaContext } from "./context.js";

/** A marketplace payment through Viva: whether it can be taken, the commission, and the payment order. */
export function vivaCheckout(app: FastifyInstance, ctx: VivaContext) {
  const { sql, config } = ctx;

  /**
   * Whether Viva can take the organisation's marketplace payments: with Academy invoicing, in
   * euros; with resale through the platform's marketplace account, with agency once the
   * organisation is a verified merchant of its ISV account with Academy's payment source.
   */
  async function candidate(tenantId: string, currency: string): Promise<VivaPick | null> {
    const viva = config.viva;
    if (!viva || currency.toUpperCase() !== "EUR") return null;
    const [r, m] = await Promise.all([routeOf(sql, tenantId), marketplaceSettings(sql)]);
    if (r.route !== "marketplace" || m.payouts.invoicing !== "academy") return null;
    const terms = await termsOf(sql, tenantId);
    if (!terms.providers.includes("viva")) return null;
    if (terms.saleModel === "resale")
      return viva.marketplace ? { saleModel: "resale", terms, merchantId: null, sourceCode: null } : null;
    if (!viva.isv) return null;
    const org = await vivaOrganisation(sql, tenantId);
    return org?.kind === "isv" && ready(org.status) && org.merchantId && org.sourceCode
      ? { saleModel: "agency", terms, merchantId: org.merchantId, sourceCode: org.sourceCode }
      : null;
  }

  /** The commission of an agency payment, fixed with the payment as Viva's ISV fee; null with resale. */
  const commissionFor = (p: VivaPick, amountCents: number) =>
    p.saleModel === "agency" ? Math.min(amountCents, commissionOf(amountCents, p.terms)) : null;

  /** Opens Viva's payment order for a stored order; returns where to send the buyer. */
  async function checkout(
    p: VivaPick,
    input: {
      tenantId: string;
      order: { id: string; amountCents: number; title: string };
      buyer: { email: string; locale: string | null };
      successUrl: string;
      cancelUrl: string;
      commissionCents: number | null;
    },
  ): Promise<string> {
    const viva = config.viva!;
    const { order } = input;
    try {
      const klarna = (await marketplaceSettings(sql)).payouts.klarna.includes("viva");
      const base = {
        amountCents: order.amountCents,
        title: order.title,
        orderId: order.id,
        email: input.buyer.email,
        locale: input.buyer.locale,
        klarna,
      };
      const code =
        p.saleModel === "agency"
          ? await createIsvOrder(viva, {
              ...base,
              merchantId: p.merchantId!,
              sourceCode: p.sourceCode!,
              isvAmountCents: input.commissionCents ?? 0,
            })
          : await createOrder(viva, base);
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set viva_order_code = ${code}, viva_merchant_id = ${p.merchantId},
        viva_return_url = ${input.successUrl}, viva_cancel_url = ${input.cancelUrl} where id = ${order.id}`,
      );
      return checkoutUrl(viva, code);
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: input.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "viva payment order failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof VivaError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { candidate, commissionFor, checkout };
}

/** A payment on the organisation's own Viva account (ADR 0271): whether it is ready, the pick, and the payment order. */
export function ownVivaCheckout(app: FastifyInstance, ctx: VivaContext) {
  const { sql, ownOf, allowedOwn } = ctx;

  async function ownReady(tenantId: string): Promise<boolean> {
    return (await allowedOwn(tenantId)) && ownAccountReady(await ownOf(tenantId));
  }
  /** How a new order on the organisation's own account is paid with Viva: where it sells there with Viva and can. */
  async function ownPick(tenantId: string): Promise<OwnVivaPick | null> {
    const [r, provider] = await Promise.all([routeOf(sql, tenantId), ownProviderOf(sql, tenantId)]);
    if (r.route !== "own" || provider !== "viva") return null;
    const a = await ownOf(tenantId);
    if (!ownAccountReady(a)) return null;
    return { tenantId, merchant: a!.merchant, sourceCode: a!.sourceCode!, klarna: a!.klarna };
  }

  /** Opens the payment order on the organisation's own account for a stored order; returns where to send the buyer. */
  async function ownCheckout(
    p: OwnVivaPick,
    input: {
      order: { id: string; amountCents: number; title: string };
      buyer: { email: string; locale: string | null };
      successUrl: string;
      cancelUrl: string;
    },
  ): Promise<string> {
    const { order } = input;
    try {
      const code = await createMerchantOrder(p.merchant, {
        amountCents: order.amountCents,
        title: order.title,
        orderId: order.id,
        email: input.buyer.email,
        locale: input.buyer.locale,
        klarna: p.klarna,
        sourceCode: p.sourceCode,
      });
      await withTenant(
        sql,
        { tenantId: p.tenantId },
        (tx) => tx`update orders set viva_order_code = ${code}, viva_merchant_id = ${p.merchant.merchantId},
        viva_return_url = ${input.successUrl}, viva_cancel_url = ${input.cancelUrl} where id = ${order.id}`,
      );
      return checkoutUrl(p.merchant, code);
    } catch (err) {
      await withTenant(
        sql,
        { tenantId: p.tenantId },
        (tx) => tx`update orders set status = 'failed' where id = ${order.id}`,
      );
      app.log.error({ err }, "viva payment order on the organisation's own account failed");
      throw new HttpError(
        502,
        "payment_provider",
        err instanceof VivaError
          ? "the payment provider refused the request"
          : "the payment provider could not be reached",
      );
    }
  }

  return { ownReady, ownPick, ownCheckout };
}
