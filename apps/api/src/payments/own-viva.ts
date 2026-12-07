import type { Tx } from "../db/client.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { vivaKeyHint, vivaUrls, type VivaMerchant } from "./viva.js";

/**
 * The organisation's own Viva merchant account (ADR 0271, 0259), kept in
 * `organisation_viva` under row security, the API key and client secret encrypted with the
 * organisation's key like its own Stripe keys. Entered in the portal only, never through MCP.
 */

const F_KEY = "organisation_viva.api_key";
const F_SECRET = "organisation_viva.client_secret";

interface Row {
  live: boolean;
  merchantId: string;
  apiKey: string;
  clientId: string;
  clientSecret: string;
  keyHint: string;
  sourceCode: string | null;
  checkedAt: Date;
  webhookCheckedAt: Date | null;
  klarna: boolean;
  updatedAt: Date;
}

export interface OwnViva {
  live: boolean;
  merchant: VivaMerchant;
  keyHint: string;
  sourceCode: string | null;
  checkedAt: Date;
  webhookCheckedAt: Date | null;
  klarna: boolean;
}

/** The account's hosts: Viva's live system or its demo, or one host for a test double. */
export const ownVivaUrls = (config: Config, live: boolean) => vivaUrls({ live, override: config.vivaApiUrl });

/** The stored account, its secrets opened; null where none is stored. Inside the organisation's transaction. */
export async function loadOwnViva(tx: Tx, tenantId: string, keyring: Keyring, config: Config): Promise<OwnViva | null> {
  const [r] = await tx<Row[]>`select * from organisation_viva where tenant_id = ${tenantId}`;
  if (!r) return null;
  return {
    live: r.live,
    keyHint: r.keyHint,
    sourceCode: r.sourceCode,
    checkedAt: r.checkedAt,
    webhookCheckedAt: r.webhookCheckedAt,
    klarna: r.klarna,
    merchant: {
      merchantId: r.merchantId,
      clientId: r.clientId,
      urls: ownVivaUrls(config, r.live),
      apiKey: await keyring.decrypt(tx, tenantId, F_KEY, r.apiKey),
      clientSecret: await keyring.decrypt(tx, tenantId, F_SECRET, r.clientSecret),
    },
  };
}

/**
 * Stores checked credentials with Academy's payment source in the account. Viva's check of the
 * webhook address stays only for the same merchant account on the same system.
 */
export async function saveOwnViva(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  input: {
    live: boolean;
    merchantId: string;
    apiKey: string;
    clientId: string;
    clientSecret: string;
    sourceCode: string;
    updatedBy: string;
  },
): Promise<void> {
  const apiKey = await keyring.encrypt(tx, tenantId, F_KEY, input.apiKey);
  const secret = await keyring.encrypt(tx, tenantId, F_SECRET, input.clientSecret);
  await tx`
    insert into organisation_viva (tenant_id, live, merchant_id, api_key, client_id, client_secret, key_hint, source_code, updated_by)
    values (${tenantId}, ${input.live}, ${input.merchantId}, ${apiKey}, ${input.clientId}, ${secret}, ${vivaKeyHint(input.clientSecret)}, ${input.sourceCode}, ${input.updatedBy})
    on conflict (tenant_id) do update set live = excluded.live, merchant_id = excluded.merchant_id, api_key = excluded.api_key, client_id = excluded.client_id,
      client_secret = excluded.client_secret, key_hint = excluded.key_hint, source_code = excluded.source_code, checked_at = now(),
      webhook_checked_at = case when excluded.merchant_id = organisation_viva.merchant_id and excluded.live = organisation_viva.live then organisation_viva.webhook_checked_at end,
      updated_by = excluded.updated_by, updated_at = now()`;
}
