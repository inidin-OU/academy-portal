/**
 * Course offers and their purchases as stored, the offer code's dependencies, and the offer view and course check
 * the routes use.
 */
import type { CourseOffer, CourseOfferSnapshot, CourseOfferPurchase } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { PlatformKms } from "../../../crypto/kms.js";
import type { Config } from "../../../config.js";
import type { Mailer } from "../../../mail/mailer.js";

/** With a mailer, a purchase that becomes active gets its confirmation (ADR 0254). */
export interface OfferDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  kms: PlatformKms;
  mailer?: Mailer;
}
/** An offer as stored: its terms frozen in the snapshot when it was made, and whether it is on sale. */
export interface OfferRow {
  id: string;
  snapshot: CourseOfferSnapshot;
  status: CourseOffer["status"];
}
/** A purchase as stored: the provider's objects it is bound to, its state and what it was bought with. */
export interface PurchaseRow {
  id: string;
  tenantId: string;
  offerId: string;
  userId: string | null;
  stripeAccount: string;
  stripeLive: boolean;
  checkoutId: string | null;
  checkoutUrl: string | null;
  checkoutRequest: Record<string, unknown>;
  subscriptionId: string | null;
  customerId: string | null;
  status: CourseOfferPurchase["status"];
  subscriptionStatus: string | null;
  accessUntil: Date | null;
  cancelAtPeriodEnd: boolean;
  cancelRequested: boolean;
  createdAt: Date;
  syncedAt: Date;
  syncError: boolean;
  /** The organisation's voucher (ADR 0223) and what it took off the first payment at checkout. */
  voucherId: string | null;
  discountCents: number;
  /** Stripe (ADR 0065) or Mollie on the organisation's own account (ADR 0270), with a voucher's payments on Mollie. */
  paymentProvider: "stripe" | "mollie";
  voucherFrom: number;
  voucherPayments: number;
  /** The waiver before buying (ADR 0254), with both statements (ADR 0285). */
  waiverAt: Date | null;
  waiverTwoStep: boolean;
}
/** The offer as the API shows it: id and status, then its snapshot's terms. */
export const offerView = (r: OfferRow): CourseOffer => ({ id: r.id, status: r.status, ...r.snapshot });
/** One row while every course of the offer is still published, listed and an active course; none otherwise. */
export const offeredCoursesAvailable = (
  tx: Tx,
  offerId: string,
) => tx`select 1 from course_offers o where o.id = ${offerId}
  and not exists (select 1 from course_offer_courses oc join courses c on c.id = oc.course_id
    where oc.offer_id = o.id and (c.status <> 'published' or not c.listed_publicly or c.deactivated_at is not null or c.kind <> 'course'))`;
