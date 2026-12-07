import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { MollieConfig } from "./mollie.js";

/**
 * The platform's Mollie account (ADR 0205), entered under Admin console → Finanzen → Mollie and
 * kept in `platform_mollie`, sealed with the master key like the platform's Stripe account.
 * `config.mollie` holds it as last read: the marketplace's Mollie payments, routes and the
 * organisations' OAuth connections read it there.
 */
export interface PlatformMollieRow {
  apiKey: Buffer;
  clientId: string | null;
  clientSecret: Buffer | null;
  keyHint: string;
  organizationId: string | null;
  organizationName: string | null;
  testmode: boolean;
  updatedAt: Date;
}

export class PlatformMollie {
  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {}

  async row(): Promise<PlatformMollieRow | null> {
    const [r] = await this.deps.sql<PlatformMollieRow[]>`select * from platform_mollie`;
    return r ?? null;
  }

  /** Reads the account again (on start, every minute, and after a change). */
  async refresh(): Promise<MollieConfig | null> {
    const r = await this.row();
    const { config, kms } = this.deps;
    config.mollie = r
      ? {
          apiKey: kms.openSecret(r.apiKey),
          clientId: r.clientId,
          clientSecret: r.clientSecret ? kms.openSecret(r.clientSecret) : null,
          testmode: r.testmode,
          organizationId: r.organizationId,
          apiUrl: config.mollieApiUrl,
          oauthUrl: config.mollieOauthUrl,
        }
      : null;
    return config.mollie;
  }
}
