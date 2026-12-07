import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { StripeConfig } from "./stripe.js";

/**
 * The platform's Stripe account (ADR 0200), entered under Admin console → Finanzen → Stripe and kept in
 * `platform_stripe`, sealed with the master key. `config.stripe` holds it as last read: everything
 * that sells in the platform's account (Premium, organisation plans, the companion's orders, the
 * marketplace) reads it there. A value given when the server is built (test doubles) stays fixed.
 */
export interface PlatformStripeRow {
  secretKey: Buffer;
  webhookSecret: Buffer;
  /** The Connect webhook's signing secret (ADR 0205). */
  connectWebhookSecret: Buffer | null;
  keyHint: string;
  accountId: string | null;
  accountName: string | null;
  livemode: boolean;
  automaticTax: boolean;
  invoices: boolean;
  updatedAt: Date;
}

export const keyHintOf = (secretKey: string) => `${secretKey.slice(0, 8)}…${secretKey.slice(-4)}`;

export class PlatformStripe {
  /** Whether the database decides (no fixed value was given in the config). */
  private readonly managed: boolean;

  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {
    this.managed = deps.config.stripe === undefined;
  }

  async row(): Promise<PlatformStripeRow | null> {
    const [r] = await this.deps.sql<PlatformStripeRow[]>`select * from platform_stripe`;
    return r ?? null;
  }

  /** Reads the account again (on start, every minute, and after a change). */
  async refresh(): Promise<StripeConfig | null> {
    if (!this.managed) return this.deps.config.stripe ?? null;
    const r = await this.row();
    const { config, kms } = this.deps;
    config.stripe = r
      ? {
          secretKey: kms.openSecret(r.secretKey),
          webhookSecret: kms.openSecret(r.webhookSecret),
          apiUrl: config.stripeApiUrl,
          automaticTax: r.automaticTax,
          invoices: r.invoices,
          connectWebhookSecret: r.connectWebhookSecret ? kms.openSecret(r.connectWebhookSecret) : null,
        }
      : null;
    return config.stripe;
  }
}
