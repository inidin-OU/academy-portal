/** The organisation's Mollie account for its offers, and a purchase's first payment opened there once. */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { accessTokenOf, ownMollieAccount } from "../../../payments/marketplace-mollie.js";
import { allowsSubscriptions, createCustomer, createPayment, MollieError } from "../../../payments/mollie.js";
import { FREE, metadataOf, webhookUrlOf, type MollieCheckoutRequest, type MollieOfferDeps } from "./mollie-shared.js";
import type { PurchaseRow } from "./rows.js";

/**
 * The organisation's Mollie account for its course offers: chosen for its own sales and taking
 * payments, and for subscriptions connected with their scopes.
 */
export async function mollieOfferAccount(
  deps: MollieOfferDeps,
  tenantId: string,
  interval: CourseOfferSnapshot["interval"],
) {
  const account = await ownMollieAccount(deps.sql, deps.config, tenantId);
  if (!account)
    throw new HttpError(
      409,
      "own_mollie_required",
      "connect the organisation's Mollie account and choose it for its sales",
    );
  if (interval !== "once" && !allowsSubscriptions(account.scopes))
    throw new HttpError(409, "mollie_reconnect_required", "connect Mollie again to allow course subscriptions");
  return account;
}

/** Opens the first payment (and the customer for a subscription) once; a purchase of 0 needs none. */
export async function ensureMollieCheckout(tx: Tx, deps: MollieOfferDeps, p: PurchaseRow) {
  if (p.checkoutId) return;
  const r = p.checkoutRequest as unknown as MollieCheckoutRequest;
  if (r.amountCents === 0) {
    await tx`update course_offer_purchases set checkout_id = ${FREE + p.id}, checkout_url = ${r.returnUrl} where id = ${p.id}`;
    p.checkoutId = FREE + p.id;
    p.checkoutUrl = r.returnUrl;
    return;
  }
  const cfg = deps.config.mollie;
  if (!cfg) throw new MollieError(503, "the platform has no Mollie account");
  const token = await accessTokenOf(deps, p.tenantId);
  if (r.recurring && !p.customerId) {
    const customerId = await createCustomer(
      cfg,
      token,
      { name: r.name, email: r.email, locale: r.locale, metadata: metadataOf(p), testmode: r.testmode },
      `course-offer-customer-${p.id}`,
    );
    await tx`update course_offer_purchases set customer_id = ${customerId} where id = ${p.id}`;
    p.customerId = customerId;
  }
  const payment = await createPayment(cfg, token, {
    amountCents: r.amountCents,
    currency: r.currency,
    description: r.description,
    redirectUrl: r.returnUrl,
    cancelUrl: r.returnUrl,
    webhookUrl: webhookUrlOf(deps.config, p),
    orderId: p.id,
    tenantId: p.tenantId,
    locale: r.locale,
    profileId: r.profileId,
    testmode: r.testmode,
    metadata: metadataOf(p),
    idempotencyKey: `course-offer-${p.id}`,
    ...(r.recurring ? { customerId: p.customerId!, sequenceType: "first" as const } : {}),
  });
  await tx`update course_offer_purchases set checkout_id = ${payment.id}, checkout_url = ${payment.checkoutUrl} where id = ${p.id}`;
  p.checkoutId = payment.id;
  p.checkoutUrl = payment.checkoutUrl;
}
