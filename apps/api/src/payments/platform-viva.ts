import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import { vivaUrls, type VivaConfig, type VivaIsv, type VivaMarketplace } from "./viva.js";

/**
 * The platform's Viva.com accounts (ADR 0205), entered under Admin console → Finanzen → Viva and
 * kept in `platform_viva`, the secrets sealed with the master key like the other providers'. The
 * marketplace account sells with resale, the ISV account lets organisations sell with agency;
 * either can be left out. `config.viva` holds them as last read.
 */
export interface PlatformVivaRow {
  live: boolean;
  partnerName: string;
  logoUrl: string;
  merchantId: string | null;
  apiKey: Buffer | null;
  clientId: string | null;
  clientSecret: Buffer | null;
  sourceCode: string | null;
  isvClientId: string | null;
  isvClientSecret: Buffer | null;
  resellerId: string | null;
  resellerKey: Buffer | null;
  isvWebhookUrl: string | null;
  keyHint: string;
  updatedAt: Date;
}

export interface SaveViva {
  live: boolean;
  partnerName: string;
  logoUrl: string;
  marketplace: VivaMarketplace | null;
  isv: VivaIsv | null;
}

export class PlatformViva {
  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {}

  async row(): Promise<PlatformVivaRow | null> {
    const [r] = await this.deps.sql<PlatformVivaRow[]>`select * from platform_viva`;
    return r ?? null;
  }

  /** The accounts as the API calls them: Viva's demo or live hosts, or a test double. */
  configOf(s: SaveViva): VivaConfig {
    return {
      live: s.live,
      partnerName: s.partnerName,
      logoUrl: s.logoUrl,
      marketplace: s.marketplace,
      isv: s.isv,
      urls: vivaUrls({ live: s.live, override: this.deps.config.vivaApiUrl }),
    };
  }

  /** Reads the accounts again (on start, every minute, and after a change). */
  async refresh(): Promise<VivaConfig | null> {
    const r = await this.row();
    const open = (b: Buffer | null) => this.deps.kms.openSecret(b!);
    this.deps.config.viva = r
      ? this.configOf({
          live: r.live,
          partnerName: r.partnerName,
          logoUrl: r.logoUrl,
          marketplace: r.merchantId
            ? {
                merchantId: r.merchantId,
                apiKey: open(r.apiKey),
                clientId: r.clientId!,
                clientSecret: open(r.clientSecret),
                sourceCode: r.sourceCode!,
              }
            : null,
          isv: r.isvClientId
            ? {
                clientId: r.isvClientId,
                clientSecret: open(r.isvClientSecret),
                resellerId: r.resellerId!,
                resellerKey: open(r.resellerKey),
              }
            : null,
        })
      : null;
    return this.deps.config.viva;
  }
}
