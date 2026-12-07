/**
 * A Stripe purchase's Checkout opened once, and each paid invoice stored as a payment with the period it pays: the
 * steps of the Stripe reconciliation that write what Stripe confirmed.
 */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { offerStripe, providerId } from "../../../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../../../payments/stripe.js";
import type { PurchaseRow } from "./rows.js";

/** An object as Stripe answers it (payments/offers-stripe.ts): read field by field, checked where it matters. */
export type StripeObject = Awaited<ReturnType<typeof offerStripe>>;
/** A Stripe object id as a path segment. */
export const encoded = (s: string) => encodeURIComponent(s);
/** Stripe's Unix seconds as a date; anything else, or 0, gives null. */
export const seconds = (n: unknown): Date | null =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;
/** An address Stripe gave that may be shown and stored: https and without credentials, else null. */
export const documentUrl = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};

/** Persist the request before calling Stripe. A timeout is retried with the SAME idempotency key and body. */
export async function ensureCheckout(tx: Tx, p: PurchaseRow, cfg: StripeConfig) {
  if (p.checkoutId) return;
  const s = await offerStripe(cfg, "POST", "checkout/sessions", p.checkoutRequest, `course-offer-${p.id}`);
  if (typeof s.url !== "string" || !documentUrl(s.url)) throw new StripeError(502, "missing Checkout URL");
  await tx`update course_offer_purchases set checkout_id = ${String(s.id)}, checkout_url = ${s.url} where id = ${p.id}`;
  p.checkoutId = String(s.id);
  p.checkoutUrl = s.url;
}

/** Whether an invoice line is the subscription's own full price for one interval, not a proration. */
const isPeriodLine = (
  x: StripeObject,
  p: PurchaseRow,
  interval: CourseOfferSnapshot["interval"],
  snapshot: CourseOfferSnapshot,
) =>
  providerId(x.subscription) === p.subscriptionId &&
  !x.proration &&
  x.price?.unit_amount === snapshot.amountCents &&
  x.price?.currency === snapshot.currency &&
  x.price?.recurring?.interval === interval &&
  x.price?.recurring?.interval_count === 1 &&
  x.quantity === 1;

/** The period a subscription invoice paid, from its line for the purchase's price; throws where none matches. */
function paidPeriod(
  p: PurchaseRow,
  invoice: StripeObject,
  interval: CourseOfferSnapshot["interval"],
  snapshot: CourseOfferSnapshot,
) {
  // The invoice line proves which period was paid; a subscription's new period alone does not.
  const lines = invoice.lines?.data;
  if (invoice.lines?.has_more || !Array.isArray(lines)) throw new StripeError(502, "incomplete subscription invoice");
  const line = lines.find((x: StripeObject) => isPeriodLine(x, p, interval, snapshot));
  const start = seconds(line?.period?.start);
  const end = seconds(line?.period?.end);
  if (!start || !end || end <= start) throw new StripeError(502, "subscription invoice has no matching paid period");
  return { start, end };
}

/** Refunded: the charge itself, or credit notes after payment for all of the invoice. */
const refundedOf = (invoice: StripeObject, pi: StripeObject["payment_intent"]) =>
  pi?.latest_charge?.refunded === true ||
  (invoice.total > 0 && invoice.post_payment_credit_notes_amount >= invoice.total);

/** Stores a paid invoice in the offer's currency as the purchase's payment, with its period when recurring. */
export async function recordPayment(
  tx: Tx,
  p: PurchaseRow,
  invoice: StripeObject,
  interval: CourseOfferSnapshot["interval"],
  snapshot: CourseOfferSnapshot,
) {
  if (invoice.status !== "paid" || invoice.currency !== snapshot.currency) return;
  const { start, end } = interval !== "once" ? paidPeriod(p, invoice, interval, snapshot) : { start: null, end: null };
  const pi = invoice.payment_intent;
  // Expanded from Stripe under a pinned schema; no financial state is trusted from webhook bodies.
  if (typeof pi === "string" || typeof pi?.latest_charge === "string")
    throw new StripeError(502, "payment not expanded");
  const refunded = refundedOf(invoice, pi);
  const amount = invoice.amount_paid;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new StripeError(502, "invalid paid amount");
  await tx`insert into course_offer_payments (tenant_id,purchase_id,provider_id,payment_intent_id,amount_cents,currency,
    period_start,period_end,paid_at,refunded,document_url)
    values (${p.tenantId},${p.id},${String(invoice.id)},${providerId(pi)},${amount},${snapshot.currency},
      ${start},${end},${seconds(invoice.status_transitions?.paid_at) ?? new Date()},${refunded},${documentUrl(invoice.hosted_invoice_url)})
    on conflict (purchase_id,provider_id) do update set refunded = excluded.refunded, document_url = excluded.document_url`;
}
