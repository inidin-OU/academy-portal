/** The shapes and services every Mollie part shares, so the parts need not import each other for them. */
import type { FastifyInstance } from "fastify";
import type { KlarnaPayer } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import { requirePermission } from "../../../auth/plugin.js";
import type { Config } from "../../../config.js";
import type { PlatformKms } from "../../../crypto/kms.js";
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

/** What the Mollie parts need from the commerce module. */
export interface MollieDeps {
  sql: Sql;
  config: Config;
  kms: PlatformKms;
  fulfil: (tx: Tx, o: PaidOrder) => Promise<Confirm | null>;
  revoke: (tx: Tx, o: PaidOrder) => Promise<void>;
  confirmPaid: (c: Confirm) => Promise<void>;
}

/**
 * The way an order is paid with Mollie: in the marketplace on the platform's account (resale) or the
 * organisation's (agency), or outside it on the organisation's own account (ADR 0268), with no fee.
 */
export type MolliePick =
  | { saleModel: "resale"; terms: MarketplaceTerms }
  | { saleModel: "agency"; terms: MarketplaceTerms; organizationId: string; profileId: string }
  | { saleModel: "own"; organizationId: string; profileId: string; klarna: boolean };

/** What a checkout passes to open a Mollie payment for a stored order. */
export interface CheckoutInput {
  tenantId: string;
  order: { id: string; amountCents: number; currency: string; title: string };
  buyer: { email: string; locale: string | null };
  successUrl: string;
  cancelUrl: string;
  /** Paid with Klarna, with the payer's name and billing address. */
  klarna?: KlarnaPayer;
}

/** The services every part closes over, built once per app. */
export function openMollie(app: FastifyInstance, deps: MollieDeps) {
  const { sql, config } = deps;
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const redirectUri = () => `${config.cell.apiUrl}/v1/payments/mollie/oauth`;
  const appReady = () => !!config.mollie?.clientId && !!config.mollie.clientSecret;
  return { deps, sql, config, admins, redirectUri, appReady };
}

/** The shared services of the Mollie parts. */
export type MollieContext = ReturnType<typeof openMollie>;
