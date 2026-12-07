import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import { PRODUCTION_URL, SANDBOX_URL, type MangopayConfig } from "./mangopay.js";

/**
 * The platform's Mangopay account (ADR 0205), entered under Admin console → Finanzen → Mangopay
 * and kept in `platform_mangopay`, the API key sealed with the master key like Stripe's and
 * Mollie's. `config.mangopay` holds it as last read: the marketplace's Mangopay payments, the
 * organisations' accounts and the payout runs read it there.
 */
export interface PlatformMangopayRow {
  clientId: string;
  apiKey: Buffer;
  keyHint: string;
  sandbox: boolean;
  hookEmail: string | null;
  hooks: Record<string, string>;
  updatedAt: Date;
}

export class PlatformMangopay {
  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {}

  async row(): Promise<PlatformMangopayRow | null> {
    const [r] = await this.deps.sql<PlatformMangopayRow[]>`select * from platform_mangopay`;
    return r ?? null;
  }

  /** The account as the API calls it: Mangopay's sandbox or production, or a test double. */
  configOf(input: { clientId: string; apiKey: string; sandbox: boolean }): MangopayConfig {
    return {
      clientId: input.clientId,
      apiKey: input.apiKey,
      sandbox: input.sandbox,
      apiUrl: this.deps.config.mangopayApiUrl || (input.sandbox ? SANDBOX_URL : PRODUCTION_URL),
    };
  }

  /** Reads the account again (on start, every minute, and after a change). */
  async refresh(): Promise<MangopayConfig | null> {
    const r = await this.row();
    this.deps.config.mangopay = r
      ? this.configOf({ clientId: r.clientId, apiKey: this.deps.kms.openSecret(r.apiKey), sandbox: r.sandbox })
      : null;
    return this.deps.config.mangopay;
  }
}
