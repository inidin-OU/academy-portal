/** The shapes and constants every Mangopay part shares, so the parts need not import each other for them. */
import type { FastifyInstance } from "fastify";
import type { KlarnaPayer, SellerField } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import { requirePermission } from "../../../auth/plugin.js";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { MarketplaceTerms } from "../../../payments/marketplace.js";
import type { Confirm } from "../confirmation.js";

/** An order as fulfilment and revocation need it. */
export interface PaidOrder {
  id: string;
  tenantId: string;
  courseId: string | null;
  liveSessionId: string | null;
  mentoringPackageId: string | null;
  userId: string | null;
}
/** An order paid through Mangopay, with its pay-in. */
export type Order = PaidOrder & { email: string | null; status: string; amountCents: number; payinId: string };

/** What the Mangopay parts need from the commerce module. */
export interface MangopayDeps {
  sql: Sql;
  config: Config;
  keyring: Keyring;
  fulfil: (tx: Tx, o: PaidOrder) => Promise<Confirm | null>;
  revoke: (tx: Tx, o: PaidOrder) => Promise<void>;
  confirmPaid: (c: Confirm) => Promise<void>;
}

/**
 * A marketplace payment through Mangopay: the terms, and the organisation as the payment's beneficiary once it is
 * verified.
 */
export interface MangopayPick {
  saleModel: MarketplaceTerms["saleModel"];
  terms: MarketplaceTerms;
  beneficiaryId: string | null;
}

/** What a checkout passes to open a Mangopay pay-in for a stored order. */
export interface MangopayCheckoutInput {
  tenantId: string;
  order: { id: string; amountCents: number; currency: string };
  buyer: { id: string; email: string; locale: string | null };
  successUrl: string;
  /** Paid with Klarna, with the payer's name and billing address: the order's title goes on Klarna's line. */
  klarna?: { payer: KlarnaPayer; title: string };
}

/** The seller data Mangopay's legal user and recipient are made from. */
export const sellerNeeds = (type: string): SellerField[] => [
  "legal_name",
  "address",
  "country",
  ...(type === "BUSINESS" ? (["registration_number"] as const) : []),
];

/** The order columns the booking reads, in the shape of `Order`. */
export const ORDER_COLUMNS = (sql: Sql) =>
  sql`id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, customer_email as email, status, amount_cents, mangopay_payin_id as payin_id`;

/** The services every part closes over, built once per app. */
export function openMangopay(app: FastifyInstance, deps: MangopayDeps) {
  const { sql, config } = deps;
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const backUrl = () => `${config.webUrl}/admin/sales?mangopay=back#payments`;
  return { deps, sql, config, admins, backUrl };
}

/** The shared services of the Mangopay parts. */
export type MangopayContext = ReturnType<typeof openMangopay>;
