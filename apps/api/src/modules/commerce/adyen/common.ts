/** The shapes, constants and pure helpers every Adyen part shares, so the parts need not import each other for them. */
import type { SellerField } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { MarketplaceTerms } from "../../../payments/marketplace.js";
import type { SellerRow } from "../../../payments/marketplace-sellers.js";
import type { OwnAdyen } from "../../../payments/own-adyen.js";
import type { AdyenCheckout } from "../../../payments/adyen.js";
import type { Confirm } from "../confirmation.js";

/** An order as the fulfilment and the revocation take it: whose it is and what it sells. */
export interface PaidOrder {
  id: string;
  tenantId: string;
  courseId: string | null;
  liveSessionId: string | null;
  mentoringPackageId: string | null;
  userId: string | null;
}
/** An order as a webhook item books it: with the buyer's email, its status, its amount and its payment link. */
export type Order = PaidOrder & { email: string | null; status: string; amountCents: number; linkId: string | null };

/** What the Adyen routes take from the app: the database, the configuration, the keyring and the order's fulfilment. */
export interface AdyenDeps {
  sql: Sql;
  config: Config;
  keyring: Keyring;
  fulfil: (tx: Tx, o: PaidOrder) => Promise<Confirm | null>;
  revoke: (tx: Tx, o: PaidOrder) => Promise<void>;
  confirmPaid: (c: Confirm) => Promise<void>;
}

/**
 * A marketplace payment through Adyen: the terms, and with agency the organisation's balance account the share is split
 * into.
 */
export interface AdyenPick {
  saleModel: MarketplaceTerms["saleModel"];
  terms: MarketplaceTerms;
  balanceAccountId: string | null;
}

/** A payment on the organisation's own Adyen merchant account (ADR 0273): a payment link there, no splits. */
export interface OwnAdyenPick {
  tenantId: string;
  account: AdyenCheckout;
  klarna: boolean;
}

/** A webhook item from the organisation's own account: only that organisation's orders, of its merchant account. */
export type Own = { tenantId: string; merchantAccount: string };

/** The events the standard webhook in the organisation's Customer Area needs, as Adyen names them. */
export const OWN_WEBHOOK_EVENTS = ["AUTHORISATION", "REFUND", "REFUND_FAILED"];

/** The seller data Adyen's legal entity is made from (the hosted onboarding asks for the rest). */
export const NEEDS: SellerField[] = ["legal_name", "country"];

/** The order columns a webhook item is matched and booked with, named as `Order` has them. */
export const ORDER_COLUMNS = (sql: Sql) =>
  sql`id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, customer_email as email, status, amount_cents, adyen_payment_link_id as link_id`;

/** The seller data Adyen's legal entity still lacks. */
export const missingOf = (s: SellerRow | null): SellerField[] =>
  NEEDS.filter((f) => (f === "legal_name" ? !s?.legalName : !s?.country));

/**
 * Ready once its key is checked and a webhook signed with its HMAC key arrived: without the webhook no payment would be
 * booked.
 */
export const ownAccountReady = (a: OwnAdyen | null) => !!a?.webhookCheckedAt;
