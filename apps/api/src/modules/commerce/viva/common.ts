/** The shapes, constants and pure helpers every Viva part shares, so the parts need not import each other for them. */
import { z } from "zod";
import type { SellerField } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { MarketplaceTerms } from "../../../payments/marketplace.js";
import type { SellerRow } from "../../../payments/marketplace-sellers.js";
import type { OwnViva } from "../../../payments/own-viva.js";
import type { VivaMerchant } from "../../../payments/viva.js";
import type { Confirm } from "../confirmation.js";

export interface PaidOrder {
  id: string;
  tenantId: string;
  courseId: string | null;
  liveSessionId: string | null;
  mentoringPackageId: string | null;
  userId: string | null;
}
export type Order = PaidOrder & {
  email: string | null;
  status: string;
  amountCents: number;
  orderCode: string | null;
  transactionId: string | null;
  merchantId: string | null;
  returnUrl: string | null;
  cancelUrl: string | null;
  state: string | null;
  saleModel: string;
};

export interface VivaDeps {
  sql: Sql;
  config: Config;
  keyring: Keyring;
  fulfil: (tx: Tx, o: PaidOrder) => Promise<Confirm | null>;
  revoke: (tx: Tx, o: PaidOrder) => Promise<void>;
  confirmPaid: (c: Confirm) => Promise<void>;
}

/** A marketplace payment through Viva: the terms, and with agency the organisation's merchant and payment source. */
export interface VivaPick {
  saleModel: MarketplaceTerms["saleModel"];
  terms: MarketplaceTerms;
  merchantId: string | null;
  sourceCode: string | null;
}

/** A payment on the organisation's own Viva account (ADR 0271): its merchant account and Academy's payment source in it. */
export interface OwnVivaPick {
  tenantId: string;
  merchant: VivaMerchant;
  sourceCode: string;
  klarna: boolean;
}
/** Reading back on the organisation's own account: only its orders, with its credentials. */
export type Own = { tenantId: string; merchant: VivaMerchant };

/** The events the webhook in the organisation's Viva dashboard needs, as Viva names them. */
export const OWN_WEBHOOK_EVENTS = ["Transaction Payment Created", "Transaction Reversal Created"];

/** The seller data a connected account of the marketplace starts from (Viva's onboarding asks for the rest). */
export const NEEDS: SellerField[] = ["legal_name", "country"];

export const ORDER_COLUMNS = (
  sql: Sql,
) => sql`id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, customer_email as email, status, amount_cents,
  viva_order_code as order_code, viva_transaction_id as transaction_id, viva_merchant_id as merchant_id, viva_return_url as return_url,
  viva_cancel_url as cancel_url, viva_state as state, sale_model`;

export const Event = z
  .object({ EventTypeId: z.coerce.number(), EventData: z.record(z.string(), z.any()).default({}) })
  .passthrough();

export const ready = (s: { verified?: boolean; acquiringEnabled?: boolean } | null | undefined) =>
  !!s?.verified && !!s.acquiringEnabled;

export const kindOf = (saleModel: string) => (saleModel === "agency" ? "isv" : "marketplace") as "isv" | "marketplace";

/** The seller data a connected account of the marketplace still lacks. */
export const missingOf = (seller: SellerRow | null) =>
  NEEDS.filter((f) => (f === "legal_name" ? !seller?.legalName : !seller?.country));

/** The seller's address as Viva's connected account takes it. */
export const addressOf = (seller: SellerRow) => ({
  street: [seller.addressLine1, seller.addressLine2].filter(Boolean).join(", ") || null,
  city: seller.city,
  postCode: seller.postalCode,
  countryCode: seller.country?.toUpperCase() ?? null,
});

/** Ready once its credentials are checked, Academy's payment source is open and Viva checked the webhook address. */
export const ownAccountReady = (a: OwnViva | null) => !!a?.sourceCode && !!a.webhookCheckedAt;
