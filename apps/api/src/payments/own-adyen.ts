import type { Tx } from "../db/client.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { adyenKeyHint, adyenUrls, type AdyenCheckout } from "./adyen.js";

/**
 * The organisation's own Adyen merchant account (ADR 0273, 0259), kept in
 * `organisation_adyen` under row security, the API key and HMAC key encrypted with the
 * organisation's key like its own Stripe and Viva keys. Entered in the portal only, never through MCP.
 */

const F_KEY = "organisation_adyen.api_key";
const F_HMAC = "organisation_adyen.hmac_key";

interface Row {
  live: boolean;
  livePrefix: string | null;
  merchantAccount: string;
  apiKey: string;
  hmacKey: string;
  keyHint: string;
  checkedAt: Date;
  webhookCheckedAt: Date | null;
  klarna: boolean;
}

export interface OwnAdyen {
  live: boolean;
  livePrefix: string | null;
  account: AdyenCheckout;
  hmacKey: string;
  keyHint: string;
  checkedAt: Date;
  webhookCheckedAt: Date | null;
  klarna: boolean;
}

/** The account's Checkout address: Adyen's test host, the live one with its prefix, or a test double. */
export const ownAdyenCheckout = (
  config: Config,
  p: { live: boolean; livePrefix: string | null; merchantAccount: string; apiKey: string },
): AdyenCheckout => ({
  merchantAccount: p.merchantAccount,
  checkoutKey: p.apiKey,
  urls: { checkout: adyenUrls({ live: p.live, livePrefix: p.livePrefix, override: config.adyenApiUrl }).checkout },
});

/** The stored account, its secrets opened; null where none is stored. Inside the organisation's transaction. */
export async function loadOwnAdyen(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  config: Config,
): Promise<OwnAdyen | null> {
  const [r] = await tx<Row[]>`select * from organisation_adyen where tenant_id = ${tenantId}`;
  if (!r) return null;
  const apiKey = await keyring.decrypt(tx, tenantId, F_KEY, r.apiKey);
  return {
    live: r.live,
    livePrefix: r.livePrefix,
    keyHint: r.keyHint,
    checkedAt: r.checkedAt,
    webhookCheckedAt: r.webhookCheckedAt,
    klarna: r.klarna,
    account: ownAdyenCheckout(config, {
      live: r.live,
      livePrefix: r.livePrefix,
      merchantAccount: r.merchantAccount,
      apiKey,
    }),
    hmacKey: await keyring.decrypt(tx, tenantId, F_HMAC, r.hmacKey),
  };
}

/**
 * Stores checked credentials. A signed webhook seen before still counts only for the same merchant
 * account on the same system with the same HMAC key.
 */
export async function saveOwnAdyen(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  input: {
    live: boolean;
    livePrefix: string | null;
    merchantAccount: string;
    apiKey: string;
    hmacKey: string;
    updatedBy: string;
  },
): Promise<void> {
  const [before] = await tx<
    Pick<Row, "live" | "merchantAccount" | "hmacKey">[]
  >`select live, merchant_account, hmac_key from organisation_adyen where tenant_id = ${tenantId}`;
  const same =
    !!before &&
    before.live === input.live &&
    before.merchantAccount === input.merchantAccount &&
    (await keyring.decrypt(tx, tenantId, F_HMAC, before.hmacKey)).toUpperCase() === input.hmacKey.toUpperCase();
  const apiKey = await keyring.encrypt(tx, tenantId, F_KEY, input.apiKey);
  const hmac = await keyring.encrypt(tx, tenantId, F_HMAC, input.hmacKey);
  await tx`
    insert into organisation_adyen (tenant_id, live, live_prefix, merchant_account, api_key, hmac_key, key_hint, updated_by)
    values (${tenantId}, ${input.live}, ${input.livePrefix}, ${input.merchantAccount}, ${apiKey}, ${hmac}, ${adyenKeyHint(input.apiKey)}, ${input.updatedBy})
    on conflict (tenant_id) do update set live = excluded.live, live_prefix = excluded.live_prefix, merchant_account = excluded.merchant_account,
      api_key = excluded.api_key, hmac_key = excluded.hmac_key, key_hint = excluded.key_hint, checked_at = now(),
      webhook_checked_at = ${same ? tx`organisation_adyen.webhook_checked_at` : null}, updated_by = excluded.updated_by, updated_at = now()`;
}
