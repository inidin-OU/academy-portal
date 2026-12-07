/** Who takes an offer's money: the organisation's own Stripe or Mollie account, and the guard on changing it. */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { getSettingsRow, ownStripe } from "../../../payments/settings.js";
import { routeOf } from "../../../payments/marketplace.js";
import { ownProviderOf } from "../../../payments/own-providers.js";
import type { StripeConfig } from "../../../payments/stripe.js";
import { HttpError } from "../../../errors.js";
import { mollieOfferAccount } from "./mollie-checkout.js";
import type { OfferDeps, PurchaseRow } from "./rows.js";

/**
 * The organisation's own Stripe for its offers. With a purchase, the account it was made on must still be the one
 * connected; without, the platform must allow own sales and the organisation must sell with Stripe.
 */
export async function merchant(
  tx: Tx,
  tenantId: string,
  deps: OfferDeps,
  purchase?: PurchaseRow,
): Promise<StripeConfig> {
  await tx`select tenant_id from payment_settings for share`;
  const settings = await getSettingsRow(tx);
  if (!settings?.accountId)
    throw new HttpError(409, "own_stripe_required", "connect an identifiable organisation Stripe account");
  if (purchase && (settings.accountId !== purchase.stripeAccount || settings.livemode !== purchase.stripeLive))
    throw new HttpError(409, "offer_account_changed", "restore the Stripe account used for this purchase");
  // Offers sell with the organisation's own account only; new ones not where the platform allows none (ADR 0200).
  if (!purchase && !(await routeOf(deps.sql, tenantId)).allowed.own)
    throw new HttpError(
      409,
      "own_stripe_not_allowed",
      "this platform doesn't let the organisation sell with its own Stripe account",
    );
  // Course offers run on Stripe's or Mollie's subscriptions: none new while the organisation sells with another provider (ADR 0259, 0270).
  if (!purchase && (await ownProviderOf(deps.sql, tenantId)) !== "stripe")
    throw new HttpError(
      409,
      "offers_need_stripe",
      "the organisation sells with another provider; course offers need its own Stripe or Mollie account",
    );
  const stripe = await ownStripe(tx, tenantId, deps.keyring, deps.config);
  if (!stripe) throw new HttpError(409, "own_stripe_required", "connect the organisation Stripe account");
  return stripe;
}
/**
 * Who takes a new offer's money: the organisation's Mollie account where it sells with it (ADR 0270),
 * else its own Stripe. Throws where neither can sell the offer.
 */
export async function sellingProvider(
  tx: Tx,
  tenantId: string,
  deps: OfferDeps,
  interval: CourseOfferSnapshot["interval"],
): Promise<"stripe" | "mollie"> {
  if ((await ownProviderOf(deps.sql, tenantId)) === "mollie") {
    if (!(await routeOf(deps.sql, tenantId)).allowed.own)
      throw new HttpError(
        409,
        "own_mollie_required",
        "this platform doesn't let the organisation sell with its own account",
      );
    await mollieOfferAccount(deps, tenantId, interval);
    return "mollie";
  }
  await merchant(tx, tenantId, deps);
  return "stripe";
}
/** Refuses a change of the organisation's Stripe account while a purchase on another one still needs it. */
export async function assertOfferAccountChange(tx: Tx, accountId: string | null, live: boolean) {
  if (
    (
      await tx`select 1 from course_offer_purchases where payment_provider = 'stripe' and
    (stripe_account is distinct from ${accountId} or stripe_live <> ${live})
    and (status = 'pending' or cancel_requested or
      (subscription_id is not null and subscription_status not in ('canceled','incomplete_expired'))) limit 1`
    )[0]
  )
    throw new HttpError(409, "offer_account_in_use", "this Stripe account still manages course purchases");
}
