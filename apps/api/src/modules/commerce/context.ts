import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { OwnProvider } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import type { Claims } from "../../auth/plugin.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Mailer } from "../../mail/mailer.js";
import { getSettingsRow } from "../../payments/settings.js";
import type { OwnProviderReady } from "../../payments/own-providers.js";
import type * as live from "../live/repo.js";
import type { Confirm } from "./confirmation.js";
import { confirmPaid, fulfil, revoke } from "./fulfilment.js";
import { mollieCommerce } from "./mollie.js";
import { mangopayCommerce } from "./mangopay.js";
import { adyenCommerce } from "./adyen.js";
import { vivaCommerce } from "./viva.js";

/** Filled by commerceRoutes: reads back what Mollie and Mangopay leave open, as their sweeps do. */
export interface ReadBackPayments {
  run?: () => Promise<void>;
}

/** What app.ts hands the commerce routes. */
export interface CommerceDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
  directory: CellDirectory;
  identities: IdentityDirectory;
  keyring: Keyring;
  kms: PlatformKms;
  mailer: Mailer;
  readBack?: ReadBackPayments;
}

/** Whether a signed-in person may see a live session (the live area's rule). */
export type CanSee = (s: live.SessionRecord, user: Claims) => boolean;

/**
 * Everything the commerce routes and their rules share: the services, the payment providers other
 * than Stripe (each registers its own webhooks and account routes), and which of them an
 * organisation can sell with on its own account.
 */
export interface Commerce extends Omit<CommerceDeps, "readBack"> {
  log: FastifyBaseLogger;
  mollie: ReturnType<typeof mollieCommerce>;
  mangopay: ReturnType<typeof mangopayCommerce>;
  adyen: ReturnType<typeof adyenCommerce>;
  viva: ReturnType<typeof vivaCommerce>;
  /**
   * The providers an organisation can sell with on its own account (ADR 0259): ready once its
   * account is connected. Stripe, Mollie (ADR 0268), Viva (ADR 0271) and Adyen (ADR 0273), in this order.
   */
  ownReady: Partial<Record<OwnProvider, OwnProviderReady>>;
  /** Sends the confirmations of an order that gave access; never fails. */
  confirmPaid: (c: Confirm) => Promise<void>;
  canSee: CanSee;
}

/** Sets up the payment providers (registering their routes on `app`) and returns the shared context. */
export function openCommerce(app: FastifyInstance, deps: CommerceDeps, canSee: CanSee): Commerce {
  const { readBack, ...services } = deps;
  const { sql, config, keyring, kms, mailer } = deps;
  const confirm = (c: Confirm) => confirmPaid({ sql, config, mailer, log: app.log }, c);
  const ownReady: Partial<Record<OwnProvider, OwnProviderReady>> = {
    stripe: (tenantId) => withTenant(sql, { tenantId }, async (tx) => (await getSettingsRow(tx)) !== undefined),
  };
  // Mollie in the marketplace (ADR 0205): its webhook, the organisations' accounts, and checkout.
  const mollie = mollieCommerce(app, { sql, config, kms, fulfil, revoke, confirmPaid: (c) => confirm(c) });
  ownReady.mollie = (tenantId) => mollie.ownReady(tenantId);
  // Mangopay in the marketplace (ADR 0205): its webhooks, the organisations' accounts, and checkout.
  const mangopay = mangopayCommerce(app, { sql, config, keyring, fulfil, revoke, confirmPaid: (c) => confirm(c) });
  // What Mollie and Mangopay leave open is read back every five minutes (lost webhooks, a maintenance
  // lock); tests run it at once.
  if (readBack)
    readBack.run = async () => {
      await mollie.sweep();
      await mangopay.sweep();
    };
  // Adyen for Platforms in the marketplace (ADR 0205): its webhooks, the organisations' account holders, and checkout.
  const adyen = adyenCommerce(app, { sql, config, keyring, fulfil, revoke, confirmPaid: (c) => confirm(c) });
  // Viva.com in the marketplace (ADR 0205) and on the organisation's own account (ADR 0271): its webhooks, the organisations' accounts, and checkout.
  const viva = vivaCommerce(app, { sql, config, keyring, fulfil, revoke, confirmPaid: (c) => confirm(c) });
  ownReady.viva = (tenantId) => viva.ownReady(tenantId);
  ownReady.adyen = (tenantId) => adyen.ownReady(tenantId);
  return { ...services, log: app.log, mollie, mangopay, adyen, viva, ownReady, confirmPaid: confirm, canSee };
}
