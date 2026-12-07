import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import { adyenUrls, type AdyenConfig } from "./adyen.js";

/**
 * The platform's Adyen account (ADR 0205), entered under Admin console → Finanzen → Adyen and
 * kept in `platform_adyen`, its keys sealed with the master key like the other providers'.
 * `config.adyen` holds it as last read: the marketplace's Adyen payments, the organisations'
 * accounts, the webhooks and the payout runs read it there.
 */
export interface PlatformAdyenRow {
  live: boolean;
  livePrefix: string | null;
  merchantAccount: string;
  balancePlatform: string;
  liableBalanceAccount: string;
  checkoutKey: Buffer;
  platformKey: Buffer;
  lemKey: Buffer;
  hmacKey: Buffer | null;
  platformHmacKey: Buffer | null;
  keyHint: string;
  updatedAt: Date;
}

export interface SaveAdyen {
  live: boolean;
  livePrefix: string | null;
  merchantAccount: string;
  balancePlatform: string;
  liableBalanceAccount: string;
  checkoutKey: string;
  platformKey: string;
  lemKey: string;
  hmacKey: string | null;
  platformHmacKey: string | null;
}

export class PlatformAdyen {
  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {}

  async row(): Promise<PlatformAdyenRow | null> {
    const [r] = await this.deps.sql<PlatformAdyenRow[]>`select * from platform_adyen`;
    return r ?? null;
  }

  /** The account as the API calls it: Adyen's test or live hosts, or a test double. */
  configOf(s: SaveAdyen): AdyenConfig {
    return {
      live: s.live,
      merchantAccount: s.merchantAccount,
      balancePlatform: s.balancePlatform,
      liableBalanceAccount: s.liableBalanceAccount,
      checkoutKey: s.checkoutKey,
      platformKey: s.platformKey,
      lemKey: s.lemKey,
      hmacKey: s.hmacKey,
      platformHmacKey: s.platformHmacKey,
      urls: adyenUrls({ live: s.live, livePrefix: s.livePrefix, override: this.deps.config.adyenApiUrl }),
    };
  }

  /** Reads the account again (on start, every minute, and after a change). */
  async refresh(): Promise<AdyenConfig | null> {
    const r = await this.row();
    const open = (b: Buffer | null) => (b ? this.deps.kms.openSecret(b) : null);
    this.deps.config.adyen = r
      ? this.configOf({
          live: r.live,
          livePrefix: r.livePrefix,
          merchantAccount: r.merchantAccount,
          balancePlatform: r.balancePlatform,
          liableBalanceAccount: r.liableBalanceAccount,
          checkoutKey: open(r.checkoutKey)!,
          platformKey: open(r.platformKey)!,
          lemKey: open(r.lemKey)!,
          hmacKey: open(r.hmacKey),
          platformHmacKey: open(r.platformHmacKey),
        })
      : null;
    return this.deps.config.adyen;
  }
}
