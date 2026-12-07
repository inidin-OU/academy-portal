import type { Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import type { StripeConfig } from "./stripe.js";
import type { PaymentRoute } from "./marketplace.js";

const F_SECRET = "payment_settings.secret_key";
const F_WEBHOOK = "payment_settings.webhook_secret";

export interface ResolvedStripe extends StripeConfig {
  /** organisation: its own Stripe account (Admin → Sales); platform: the platform's, as a marketplace (ADR 0200). */
  source: "organisation" | "platform";
}

export interface PaymentSettingsRow {
  secretKey: string;
  webhookSecret: string;
  keyHint: string;
  accountId: string | null;
  accountName: string | null;
  livemode: boolean;
  automaticTax: boolean;
  invoices: boolean;
  /** Payment on invoice (migrations/0106_pay_on_invoice.sql). */
  invoicePayment: boolean;
  invoiceDueDays: number;
  invoiceAccess: "booking" | "payment";
  /** The organisation charges no VAT, e.g. under its country's small-business scheme (migrations/0107): Stripe Tax stays off. */
  smallBusiness: boolean;
  /** The note on every invoice, in the organisation's own words (migrations/0267, ADR 0205). */
  invoiceNote: string | null;
  /** Why it charges no VAT, in its own words, under every price while smallBusiness is on (migrations/0344, ADR 0287). */
  vatNote: string | null;
  updatedAt: Date;
}

export const getSettingsRow = async (tx: Tx) => {
  const [row] = await tx<PaymentSettingsRow[]>`select * from payment_settings`;
  return row;
};

/** The organisation's own Stripe account, whichever way it sells now: its webhook and its orders still need it. */
export async function ownStripe(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  config: Config,
): Promise<ResolvedStripe | null> {
  const row = await getSettingsRow(tx);
  if (!row) return null;
  return {
    source: "organisation",
    secretKey: await keyring.decrypt(tx, tenantId, F_SECRET, row.secretKey),
    webhookSecret: await keyring.decrypt(tx, tenantId, F_WEBHOOK, row.webhookSecret),
    apiUrl: config.stripeApiUrl,
    // Without VAT Stripe Tax stays off; the organisation's note says why, in its words.
    automaticTax: row.automaticTax && !row.smallBusiness,
    invoices: row.invoices,
    invoiceFooter: row.invoiceNote,
  };
}

/** The platform's account for an organisation selling through the marketplace. */
const platformFor = (config: Config): ResolvedStripe | null =>
  config.stripe ? { source: "platform", ...config.stripe } : null;

/** The Stripe account a new order of the organisation goes to, by the way it sells (payments/marketplace.ts). */
export async function stripeFor(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  config: Config,
  route: PaymentRoute | null,
): Promise<ResolvedStripe | null> {
  if (route === "own") return ownStripe(tx, tenantId, keyring, config);
  return route === "marketplace" ? platformFor(config) : null;
}

/** The account an order was taken with (`orders.stripe_account`). */
export async function stripeOfOrder(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  config: Config,
  account: "organisation" | "platform",
): Promise<ResolvedStripe | null> {
  return account === "platform" ? platformFor(config) : ownStripe(tx, tenantId, keyring, config);
}

export async function saveSettings(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  input: {
    secretKey: string;
    webhookSecret: string;
    accountId: string | null;
    accountName: string | null;
    automaticTax: boolean;
    invoices: boolean;
    smallBusiness: boolean;
    invoiceNote?: string | null;
    vatNote?: string | null;
    updatedBy: string;
  },
) {
  const secret = await keyring.encrypt(tx, tenantId, F_SECRET, input.secretKey);
  const webhook = await keyring.encrypt(tx, tenantId, F_WEBHOOK, input.webhookSecret);
  const hint = `${input.secretKey.slice(0, 8)}…${input.secretKey.slice(-4)}`;
  const livemode = /^(sk|rk)_live_/.test(input.secretKey);
  await tx`
    insert into payment_settings (tenant_id, secret_key, webhook_secret, key_hint, account_id, account_name, livemode, automatic_tax, invoices, small_business, invoice_note, vat_note, updated_by)
    values (${tenantId}, ${secret}, ${webhook}, ${hint}, ${input.accountId}, ${input.accountName}, ${livemode}, ${input.automaticTax && !input.smallBusiness}, ${input.invoices}, ${input.smallBusiness},
            ${input.invoiceNote ?? null}, ${input.vatNote ?? null}, ${input.updatedBy})
    on conflict (tenant_id) do update set
      secret_key = excluded.secret_key, webhook_secret = excluded.webhook_secret, key_hint = excluded.key_hint,
      account_id = excluded.account_id, account_name = excluded.account_name, livemode = excluded.livemode,
      automatic_tax = excluded.automatic_tax, invoices = excluded.invoices, small_business = excluded.small_business,
      -- Left out, the note stays as it is.
      invoice_note = ${input.invoiceNote === undefined ? tx`payment_settings.invoice_note` : tx`excluded.invoice_note`},
      vat_note = ${input.vatNote === undefined ? tx`payment_settings.vat_note` : tx`excluded.vat_note`}, updated_by = excluded.updated_by, updated_at = now()
  `;
}

/** Updates only the options, keeping the stored keys. */
export async function saveOptions(
  tx: Tx,
  input: {
    automaticTax: boolean;
    invoices: boolean;
    smallBusiness: boolean;
    invoiceNote?: string | null;
    vatNote?: string | null;
    updatedBy: string;
  },
) {
  const rows = await tx`
    update payment_settings set automatic_tax = ${input.automaticTax && !input.smallBusiness}, invoices = ${input.invoices}, small_business = ${input.smallBusiness},
      invoice_note = ${input.invoiceNote === undefined ? tx`invoice_note` : input.invoiceNote},
      vat_note = ${input.vatNote === undefined ? tx`vat_note` : input.vatNote}, updated_by = ${input.updatedBy}, updated_at = now()
  `;
  return rows.count > 0;
}
