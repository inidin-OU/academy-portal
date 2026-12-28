/**
 * The pieces of Stripe Academy needs, over plain HTTPS (no SDK dependency): hosted Checkout
 * Sessions to take a payment, reading one back for its invoice and receipt, and verification of
 * signed webhooks. Card details never touch Academy: the buyer pays on Stripe's page.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { unreadBody } from "../logging/ignored.js";

/** The Stripe account Academy works with: its keys, address, and how tax and invoices are made. */
export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
  apiUrl: string;
  automaticTax: boolean;
  invoices: boolean;
  /** A note at the foot of every invoice, in the seller's own words (e.g. why no VAT is charged). */
  invoiceFooter?: string | null;
  /** The platform's Connect webhook (events of connected accounts, ADR 0205). */
  connectWebhookSecret?: string | null;
}

/** Stripe refused a request: its HTTP status and its text. */
export class StripeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Stripe's form encoding for nested parameters: a[b][0][c]=v. */
export function formEncode(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v))
      v.forEach((item, i) =>
        typeof item === "object"
          ? formEncode(item as Record<string, unknown>, `${key}[${i}]`, out)
          : out.append(`${key}[${i}]`, String(item)),
      );
    else if (typeof v === "object") formEncode(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

/** What a Checkout Session is made from. */
export interface CheckoutInput {
  amountCents: number;
  currency: string;
  productName: string;
  productDescription?: string;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
  /** Our order id: carried in metadata and as client_reference_id. */
  orderId: string;
  tenantId: string;
  locale?: string | null;
  /** A coupon of the organisation's Stripe for a voucher (see createCoupon): Stripe takes the discount off and shows it on the invoice. */
  couponId?: string;
  /**
   * A marketplace sale with the organisation as seller (ADR 0205): `direct` charges its
   * connected account, `destination` charges the platform's account for it; the platform keeps the
   * commission as application fee, and the invoice is the organisation's.
   */
  connect?: { account: string; charge: "direct" | "destination"; applicationFeeCents: number };
  /** Academy calculates the tax and issues the invoice itself (ADR 0205): Stripe does neither. */
  academyInvoice?: boolean;
  /** Klarna stays off Stripe's page even where the dashboard turns it on: a marketplace without Klarna through Stripe. */
  excludeKlarna?: boolean;
  /** Shown above the pay button: the buyer's waiver of the right of withdrawal (ADR 0254). */
  submitMessage?: string;
}

/**
 * The session's last parameters: the invoice Stripe makes (unless Academy invoices), issued by the connected
 * account for a destination charge; the voucher's coupon; Klarna left out; the text above the pay button.
 */
function closingParams(cfg: StripeConfig, input: CheckoutInput) {
  const c = input.connect;
  const issuer = c?.charge === "destination" ? { issuer: { type: "account", account: c.account } } : {};
  return {
    ...(input.academyInvoice
      ? {}
      : {
          invoice_creation: {
            enabled: true,
            ...(cfg.invoiceFooter || c?.charge === "destination"
              ? { invoice_data: { ...(cfg.invoiceFooter ? { footer: cfg.invoiceFooter } : {}), ...issuer } }
              : {}),
          },
        }),
    ...(input.couponId ? { discounts: [{ coupon: input.couponId }] } : {}),
    ...(input.excludeKlarna ? { excluded_payment_method_types: ["klarna"] } : {}),
    ...(input.submitMessage ? { custom_text: { submit: { message: input.submitMessage.slice(0, 1200) } } } : {}),
  };
}

/** A hosted Checkout Session for one order (once per order); returns its id and where to send the buyer. */
export async function createCheckoutSession(
  cfg: StripeConfig,
  input: CheckoutInput,
): Promise<{ id: string; url: string }> {
  const metadata = { order_id: input.orderId, tenant_id: input.tenantId };
  const c = input.connect;
  // Tax for a connected account needs its own registrations at Stripe; Academy's own tax is handled apart (academyInvoice).
  const automaticTax = cfg.automaticTax && !c && !input.academyInvoice;
  const connectPayment = c
    ? {
        application_fee_amount: c.applicationFeeCents,
        ...(c.charge === "destination" ? { on_behalf_of: c.account, transfer_data: { destination: c.account } } : {}),
      }
    : {};
  const body = formEncode({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: input.currency,
          unit_amount: input.amountCents,
          product_data: {
            name: input.productName,
            ...(input.productDescription ? { description: input.productDescription.slice(0, 500) } : {}),
          },
          ...(automaticTax ? { tax_behavior: "inclusive" } : {}),
        },
      },
    ],
    customer_email: input.customerEmail,
    client_reference_id: input.orderId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    metadata,
    payment_intent_data: { metadata, ...connectPayment },
    // Unpaid sessions lapse after an hour; the order then expires.
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    locale: input.locale ?? "auto",
    ...(automaticTax ? { automatic_tax: { enabled: true } } : {}),
    // Every paid offer gets an invoice from the organisation's Stripe, with the buyer's address and
    // VAT ID on it (learners find it under Purchases & invoices).
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    ...closingParams(cfg, input),
  });
  const res = await fetch(`${cfg.apiUrl}/v1/checkout/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      // A retried request for the same order never opens a second session.
      "idempotency-key": `checkout-${input.orderId}`,
      // A direct charge is the connected account's own.
      ...(c?.charge === "direct" ? { "Stripe-Account": c.account } : {}),
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id || !json.url)
    throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  return { id: json.id, url: json.url };
}

/**
 * A coupon in the organisation's Stripe for one of its vouchers (the voucher itself, its rules and
 * redemptions live in Academy): a percentage or an amount off, once per checkout.
 */
export async function createCoupon(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  input: {
    voucherId: string;
    name: string;
    percentOff: number | null;
    amountOffCents: number | null;
    currency: string | null;
    durationMonths?: number | null;
  },
): Promise<string> {
  const body = formEncode({
    // On a subscription: once, or for a number of months (ADR 0223).
    ...(input.durationMonths
      ? { duration: "repeating", duration_in_months: input.durationMonths }
      : { duration: "once" }),
    name: input.name.slice(0, 40),
    metadata: { voucher_id: input.voucherId },
    ...(input.percentOff !== null
      ? { percent_off: input.percentOff }
      : { amount_off: input.amountOffCents, currency: input.currency }),
  });
  const res = await fetch(`${cfg.apiUrl}/v1/coupons`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      "idempotency-key": `coupon-${input.voucherId}-${input.durationMonths ?? "once"}-${cfg.secretKey.slice(-6)}`,
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  return json.id;
}

/** Who an invoice is made out to (payment on invoice): a company or a person, with their address. */
export interface BillingDetails {
  name: string;
  email: string;
  line1: string;
  line2?: string;
  postalCode: string;
  city: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  vatId?: string;
}

async function stripePost(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  path: string,
  params: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: formEncode(params),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as Record<string, unknown> & {
    error?: { message?: string };
  };
  if (!res.ok) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  return json;
}

/**
 * Payment on invoice: a customer with the billing details, an invoice of the organisation's
 * Stripe sent to them with the days to pay, its one line, finalised and emailed. Stripe's page
 * shows the bank details; the invoice.paid webhook confirms the payment.
 */
export async function createInvoice(
  cfg: StripeConfig,
  input: {
    orderId: string;
    tenantId: string;
    billing: BillingDetails;
    amountCents: number;
    currency: string;
    description: string;
    dueDays: number;
    couponId?: string;
    locale?: string | null;
  },
): Promise<{ id: string; number: string | null; hostedUrl: string | null }> {
  const metadata = { order_id: input.orderId, tenant_id: input.tenantId };
  const b = input.billing;
  const customer = await stripePost(
    cfg,
    "/v1/customers",
    {
      name: b.name,
      email: b.email,
      address: { line1: b.line1, line2: b.line2, postal_code: b.postalCode, city: b.city, country: b.country },
      ...(input.locale ? { preferred_locales: [input.locale] } : {}),
      ...(b.vatId ? { tax_id_data: [{ type: "eu_vat", value: b.vatId }] } : {}),
      metadata,
    },
    `customer-${input.orderId}`,
  );
  const invoice = await stripePost(
    cfg,
    "/v1/invoices",
    {
      customer: customer.id,
      collection_method: "send_invoice",
      days_until_due: input.dueDays,
      ...(cfg.invoiceFooter ? { footer: cfg.invoiceFooter } : {}),
      metadata,
      ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
      ...(input.couponId ? { discounts: [{ coupon: input.couponId }] } : {}),
    },
    `invoice-${input.orderId}`,
  );
  await stripePost(
    cfg,
    "/v1/invoiceitems",
    {
      customer: customer.id,
      invoice: invoice.id,
      amount: input.amountCents,
      currency: input.currency,
      description: input.description.slice(0, 500),
      ...(cfg.automaticTax ? { tax_behavior: "inclusive" } : {}),
      metadata,
    },
    `invoiceitem-${input.orderId}`,
  );
  const final = await stripePost(cfg, `/v1/invoices/${invoice.id}/finalize`, {}, `finalize-${input.orderId}`);
  await stripePost(cfg, `/v1/invoices/${invoice.id}/send`, {}, `send-${input.orderId}`);
  return {
    id: String(invoice.id),
    number: (final.number as string | null) ?? null,
    hostedUrl: (final.hosted_invoice_url as string | null) ?? null,
  };
}

/** What a Checkout Session charged, from its webhook event or read back from Stripe. */
export interface CheckoutAmounts {
  /** What was paid, after the discount. */
  totalCents: number | null;
  subtotalCents: number | null;
  discountCents: number;
  taxCents: number | null;
  invoiceId: string | null;
}

/** The amounts of a Checkout Session: total, subtotal, discount, tax, and its invoice. */
export function checkoutAmounts(obj: Record<string, unknown>): CheckoutAmounts {
  const totals = (obj.total_details ?? {}) as { amount_discount?: number; amount_tax?: number };
  const invoice = obj.invoice;
  return {
    totalCents: typeof obj.amount_total === "number" ? obj.amount_total : null,
    subtotalCents: typeof obj.amount_subtotal === "number" ? obj.amount_subtotal : null,
    discountCents: totals.amount_discount ?? 0,
    taxCents: typeof totals.amount_tax === "number" ? totals.amount_tax : null,
    invoiceId:
      typeof invoice === "string"
        ? invoice
        : invoice && typeof invoice === "object"
          ? String((invoice as { id: unknown }).id)
          : null,
  };
}

/** A paid Checkout Session's documents: its invoice (number, hosted page with the PDF) and the card receipt. */
export interface CheckoutDocuments extends CheckoutAmounts {
  invoiceNumber: string | null;
  invoiceUrl: string | null;
  receiptUrl: string | null;
}

/** Reads a paid Checkout Session back with its invoice and the card receipt. */
export async function retrieveCheckoutDocuments(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  sessionId: string,
): Promise<CheckoutDocuments> {
  const query = new URLSearchParams([
    ["expand[]", "invoice"],
    ["expand[]", "payment_intent.latest_charge"],
  ]);
  const res = await fetch(`${cfg.apiUrl}/v1/checkout/sessions/${encodeURIComponent(sessionId)}?${query}`, {
    headers: { authorization: `Bearer ${cfg.secretKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as Record<string, unknown> & {
    error?: { message?: string };
  };
  if (!res.ok) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  const invoice = (json.invoice && typeof json.invoice === "object" ? json.invoice : null) as {
    number?: string | null;
    hosted_invoice_url?: string | null;
  } | null;
  const charge = ((json.payment_intent as { latest_charge?: unknown } | null)?.latest_charge ?? null) as {
    receipt_url?: string | null;
  } | null;
  return {
    ...checkoutAmounts(json),
    invoiceNumber: invoice?.number ?? null,
    invoiceUrl: invoice?.hosted_invoice_url ?? null,
    receiptUrl: charge && typeof charge === "object" ? (charge.receipt_url ?? null) : null,
  };
}

/**
 * The Checkout Session that took a payment intent's payment, read back from Stripe (on a connected
 * account when given); null when no session took it.
 */
export async function checkoutSessionOfPayment(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  paymentIntent: string,
  account?: string | null,
): Promise<Record<string, unknown> | null> {
  const query = new URLSearchParams({ payment_intent: paymentIntent, limit: "1" });
  const res = await fetch(`${cfg.apiUrl}/v1/checkout/sessions?${query}`, {
    headers: { authorization: `Bearer ${cfg.secretKey}`, ...(account ? { "Stripe-Account": account } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as {
    data?: Record<string, unknown>[];
    error?: { message?: string };
  };
  if (!res.ok) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  return json.data?.[0] ?? null;
}

/** A webhook event as Stripe sends it. */
export interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

/**
 * Checks the Stripe-Signature header: HMAC-SHA256 of `${t}.${rawBody}` with the endpoint's
 * signing secret, compared in constant time, and a timestamp within the tolerance (replays).
 */
export function verifyWebhook(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
  toleranceSeconds = 300,
  now = Date.now(),
): StripeEvent {
  if (!header) throw new StripeError(400, "missing Stripe-Signature header");
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !signatures.length) throw new StripeError(400, "malformed Stripe-Signature header");
  if (Math.abs(now / 1000 - t) > toleranceSeconds)
    throw new StripeError(400, "webhook timestamp outside the tolerance");
  const expected = createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest();
  const ok = signatures.some((s) => {
    const given = Buffer.from(s, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!ok) throw new StripeError(400, "webhook signature does not match");
  return JSON.parse(rawBody.toString("utf8")) as StripeEvent;
}

/** Builds a valid Stripe-Signature header (tests and local tooling). */
export function signWebhook(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex")}`;
}

/** The Stripe account behind a secret key: checks the key and names the account for admins. */
export async function fetchAccount(
  apiUrl: string,
  secretKey: string,
): Promise<{ id: string | null; name: string | null }> {
  const res = await fetch(`${apiUrl}/v1/account`, {
    headers: { authorization: `Bearer ${secretKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(unreadBody("payments.stripe", {}))) as {
    id?: string;
    business_profile?: { name?: string | null };
    settings?: { dashboard?: { display_name?: string | null } };
    error?: { message?: string };
  };
  if (res.status === 401) throw new StripeError(401, json.error?.message ?? "invalid API key");
  // Restricted keys may not read the account: the key still works for Checkout.
  if (res.status === 403) return { id: null, name: null };
  if (!res.ok) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
  return { id: json.id ?? null, name: json.settings?.dashboard?.display_name ?? json.business_profile?.name ?? null };
}
