/**
 * Course bundles and subscriptions through Mollie on the organisation's own account (ADR 0270,
 * 0259). A bundle is one payment. A subscription starts with Mollie's first payment,
 * which gives a mandate on the buyer as the organisation's customer; a Mollie subscription on that
 * mandate charges every month or year after, a few days before each period. Every read is made
 * with the organisation's token and checked against the purchase it belongs to; a webhook only
 * names what to read. As for Stripe (ADR 0065), access needs a paid, not refunded period covering
 * now. Mollie has no coupons, so an organisation's voucher changes the subscription's amount for
 * its payments and back. Academy invoices every paid period in the organisation's name.
 *
 * The parts are in offers/: what they share (mollie-shared.ts), the account and the first payment
 * (mollie-checkout.ts), the reconciliation (mollie-reconcile.ts) and the subscription's half of it
 * (mollie-subscription.ts). This file is what the rest imports, with the account's use and the invoices.
 */
import type { CourseOfferPurchase } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { invoiceOfferPayment, offerInvoiceUrls, type Buyer } from "../../payments/marketplace-invoices.js";
import type { MollieOfferDeps } from "./offers/mollie-shared.js";

export type { MollieOfferDeps, MollieCheckoutRequest } from "./offers/mollie-shared.js";
export {
  CHARGE_AHEAD_DAYS,
  MOLLIE_MINIMUM_CENTS,
  addInterval,
  voucherPaymentsOf,
  amountFor,
  assertMollieAmount,
} from "./offers/mollie-shared.js";
export { mollieOfferAccount, ensureMollieCheckout } from "./offers/mollie-checkout.js";
export { reconcileMolliePurchase } from "./offers/mollie-reconcile.js";

/** Whether the organisation's Mollie account still runs course purchases (another bound one, when `keepOrg` is given). */
export async function mollieOffersInUse(sql: Sql, tenantId: string, keepOrg?: string): Promise<boolean> {
  const keep = keepOrg ?? null;
  const [r] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx`select 1 from course_offer_purchases where payment_provider = 'mollie'
    and (${keep}::text is null or stripe_account <> ${keep})
    and (status = 'pending' or cancel_requested or (subscription_id is not null and coalesce(subscription_status, '') not in ('canceled', 'completed', 'suspended')))
    limit 1`,
  );
  return !!r;
}

/** Academy's invoices for the purchase's paid payments that have none yet, in the organisation's name. */
export async function invoiceMolliePurchase(sql: Sql, tenantId: string, purchaseId: string, buyer: Buyer | null) {
  if (!buyer) return;
  const ids = await withTenant(
    sql,
    { tenantId },
    (tx) =>
      tx<{ id: string }[]>`select id from course_offer_payments where purchase_id = ${purchaseId} order by paid_at`,
  );
  for (const { id } of ids) await invoiceOfferPayment(sql, id, buyer);
}

/** The invoices' addresses on a list of purchases: Mollie's payments have Academy's invoice, signed for a day. */
export async function linkMollieInvoices(
  deps: Pick<MollieOfferDeps, "sql" | "config">,
  purchases: CourseOfferPurchase[],
): Promise<CourseOfferPurchase[]> {
  const ids = purchases.filter((p) => p.provider === "mollie").flatMap((p) => p.payments.map((x) => x.id));
  const urls = await offerInvoiceUrls(deps, ids);
  return purchases.map((p) =>
    p.provider === "mollie"
      ? { ...p, payments: p.payments.map((x) => ({ ...x, documentUrl: urls.get(x.id) ?? null })) }
      : p,
  );
}
