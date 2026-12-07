import type {
  InvoicePaymentOptionsRequest,
  PaymentRouteRequest,
  PaymentSettingsRequest,
  PaymentSettingsView,
} from "@academy/contracts";
import type { z } from "zod";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { fetchAccount, StripeError } from "../../payments/stripe.js";
import { getSettingsRow, saveOptions, saveSettings } from "../../payments/settings.js";
import { marketplaceSettings, routeOf, termsOf } from "../../payments/marketplace.js";
import { ownChoices, ownProviderOf } from "../../payments/own-providers.js";
import type { Commerce } from "./context.js";
import { assertOfferAccountChange } from "./offers.js";

// The organisation's own Stripe account and its options (Admin → Sales).

type SettingsBody = z.output<typeof PaymentSettingsRequest>;
type SettingsRow = Awaited<ReturnType<typeof getSettingsRow>>;

const webhookUrl = (config: Config, tenantId: string) => `${config.cell.apiUrl}/v1/payments/stripe/webhook/${tenantId}`;
const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  // Payment on invoice.
  "invoice.paid",
  "invoice.voided",
  "invoice.marked_uncollectible",
  "invoice.payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
];

const accountOf = (row: SettingsRow): PaymentSettingsView["account"] =>
  row
    ? {
        id: row.accountId,
        name: row.accountName,
        keyHint: row.keyHint,
        livemode: row.livemode,
        updatedAt: row.updatedAt.toISOString(),
      }
    : null;

const taxOptionsOf = (row: SettingsRow) => ({
  automaticTax: row?.automaticTax ?? false,
  smallBusiness: row?.smallBusiness ?? false,
  invoiceNote: row?.invoiceNote ?? null,
  vatNote: row?.vatNote ?? null,
});

const invoicePaymentOf = (row: SettingsRow, available: boolean): PaymentSettingsView["invoicePayment"] => ({
  available,
  enabled: row?.invoicePayment ?? false,
  dueDays: row?.invoiceDueDays ?? 14,
  access: row?.invoiceAccess ?? "payment",
});

/** How the organisation takes payments: its way of selling, its own account and options, the providers it can choose. */
export async function paymentSettingsView(c: Commerce, tenantId: string): Promise<PaymentSettingsView> {
  const row = await withTenant(c.sql, { tenantId }, (tx) => getSettingsRow(tx));
  const r = await routeOf(c.sql, tenantId);
  const source =
    r.route === "own" && row ? "organisation" : r.route === "marketplace" && c.config.stripe ? "marketplace" : null;
  const [own, choices, m, terms] = await Promise.all([
    ownProviderOf(c.sql, tenantId),
    ownChoices(c.ownReady, tenantId),
    marketplaceSettings(c.sql),
    termsOf(c.sql, tenantId),
  ]);
  // Academy invoices in the organisation's name: on its own account without Stripe, or as agency where the host lets Academy invoice.
  const academyInvoices =
    (r.route === "own" && own !== "stripe") ||
    (r.route === "marketplace" && terms.saleModel === "agency" && m.payouts.invoicing === "academy");
  return {
    source,
    route: { allowed: r.allowed, choice: r.choice, current: r.route, marketplaceReady: Boolean(c.config.stripe) },
    account: accountOf(row),
    ...taxOptionsOf(row),
    // Every paid offer gets an invoice (ADR 0023); the stored option no longer turns them off.
    invoices: true,
    invoicePayment: invoicePaymentOf(row, source === "organisation" && own === "stripe"),
    webhookUrl: webhookUrl(c.config, tenantId),
    webhookEvents: WEBHOOK_EVENTS,
    ownProvider: { current: own, choices },
    academyInvoices,
  };
}

/** Where the platform allows no own account (a marketplace only, ADR 0200), none is connected. */
export async function ownAllowed(sql: Sql, tenantId: string) {
  if (!(await routeOf(sql, tenantId)).allowed.own)
    throw new HttpError(
      409,
      "own_stripe_not_allowed",
      "this platform doesn't let the organisation sell with its own Stripe account",
    );
}

/** An empty note is no note; a note not sent stays as it is. */
const noteOf = (note: string | null | undefined) => (note === undefined ? undefined : note || null);

/** Saves the options only, keeping the stored keys; without stored keys there is nothing to save them to. */
export async function saveStripeOptions(c: Commerce, user: Claims, body: SettingsBody) {
  const saved = await withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
    const invoiceNote = noteOf(body.invoiceNote);
    const vatNote = noteOf(body.vatNote);
    const ok = await saveOptions(tx, {
      automaticTax: body.automaticTax,
      invoices: body.invoices,
      smallBusiness: body.smallBusiness,
      invoiceNote,
      vatNote,
      updatedBy: user.sub,
    });
    if (ok)
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "payments.options_changed",
        details: {
          automaticTax: body.automaticTax,
          invoices: body.invoices,
          smallBusiness: body.smallBusiness,
          ...(invoiceNote !== undefined ? { invoiceNote: invoiceNote !== null } : {}),
          ...(vatNote !== undefined ? { vatNote: vatNote !== null } : {}),
        },
      });
    return ok;
  });
  if (!saved)
    throw new HttpError(400, "stripe_keys_required", "enter the Stripe secret key and webhook signing secret");
}

/** Locks the organisation's payment settings for a change of its account. */
const lockPaymentSettings = (tx: Tx) => tx`select tenant_id from payment_settings for update`;

/** The account a secret key belongs to, as Stripe says. */
async function stripeAccountOf(c: Commerce, secretKey: string): Promise<{ id: string | null; name: string | null }> {
  try {
    return await fetchAccount(c.config.stripeApiUrl, secretKey);
  } catch (err) {
    if (err instanceof StripeError && err.status === 401)
      throw new HttpError(400, "stripe_key_invalid", "Stripe did not accept this secret key");
    c.log.warn({ err }, "stripe account check failed");
    throw new HttpError(502, "payment_provider", "Stripe could not be reached to check the key; try again");
  }
}

/** Connects the organisation's Stripe account. The key is checked with Stripe before it is saved. */
export async function connectOwnStripe(c: Commerce, user: Claims, body: SettingsBody) {
  const { secretKey, webhookSecret } = body;
  if (!secretKey || !webhookSecret)
    throw new HttpError(400, "stripe_keys_required", "enter the Stripe secret key and webhook signing secret");
  const account = await stripeAccountOf(c, secretKey);
  await withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
    await lockPaymentSettings(tx);
    await assertOfferAccountChange(tx, account.id, /^(sk|rk)_live_/.test(secretKey));
    await saveSettings(tx, user.tid, c.keyring, {
      ...body,
      invoiceNote: noteOf(body.invoiceNote),
      vatNote: noteOf(body.vatNote),
      secretKey,
      webhookSecret,
      accountId: account.id,
      accountName: account.name,
      updatedBy: user.sub,
    });
    // Ids only: no keys in the audit trail.
    await audit(tx, {
      tenantId: user.tid,
      actorId: user.sub,
      action: "payments.connected",
      details: { accountId: account.id, livemode: /^(sk|rk)_live_/.test(secretKey) },
    });
  });
  return { ok: true, account };
}

/** Keeps the way the organisation sells, with who chose it and when (ADR 0200). */
export const saveRoute = (sql: Sql, user: Claims, route: z.output<typeof PaymentRouteRequest>["route"]) =>
  sql`insert into organisation_payments (tenant_id, route, route_by, route_at) values (${user.tid}, ${route}, ${user.sub}, now())
      on conflict (tenant_id) do update set route = excluded.route, route_by = excluded.route_by, route_at = excluded.route_at`;

/** Payment on invoice (ADR 0023): only with the organisation's own Stripe account. */
export async function saveInvoicePayment(tx: Tx, user: Claims, body: z.output<typeof InvoicePaymentOptionsRequest>) {
  const rows = await tx`
        update payment_settings set invoice_payment = ${body.enabled}, invoice_due_days = ${body.dueDays}, invoice_access = ${body.access}, updated_by = ${user.sub}, updated_at = now()
      `;
  if (rows.count === 0) throw new HttpError(409, "own_stripe_required", "connect your own Stripe account first");
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "payments.invoice_options_changed",
    details: body,
  });
}

/** Disconnects the organisation's own Stripe account. */
export async function disconnectOwnStripe(tx: Tx, user: Claims) {
  await lockPaymentSettings(tx);
  await assertOfferAccountChange(tx, null, false);
  const rows = await tx`delete from payment_settings`;
  if (rows.count === 0) throw notFound("payment settings");
  await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "payments.disconnected" });
}
