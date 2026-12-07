import type { InvoiceBooking } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { createInvoice, type BillingDetails, type StripeConfig } from "../../payments/stripe.js";
import { getSettingsRow } from "../../payments/settings.js";
import { lockLive } from "../live/logistics-common.js";
import type { Commerce } from "./context.js";
import {
  bookFree,
  couponFor,
  coversAll,
  draftOf,
  failOrder,
  openOrder,
  priced,
  providerError,
  type Sale,
} from "./checkout.js";
import { fulfil } from "./fulfilment.js";
import { orderItem, waiverOf, type Buyer, type Item, type Org } from "./items.js";
import { insertInvoiceOrder, keepInvoiceOfOrder } from "./repo.js";
import { stripeOf, twoStepOf } from "./selling.js";

/** What the buyer asked for when booking on invoice. */
export interface InvoiceRequest {
  billing: Omit<BillingDetails, "email"> & { email?: string };
  voucher?: string;
  waiver?: boolean;
  waiverAcknowledged?: boolean;
}

/** The Stripe invoice of an order booked on invoice. */
interface InvoiceToIssue {
  stripe: StripeConfig;
  orderId: string;
  billing: InvoiceRequest["billing"];
  email: string;
  dueDays: number;
  couponId: string | undefined;
}

/** Issues the order's Stripe invoice; a refused or failed request marks the order failed. */
async function issueInvoice(c: Commerce, s: Sale, x: InvoiceToIssue) {
  try {
    return await createInvoice(x.stripe, {
      orderId: x.orderId,
      tenantId: s.o.id,
      billing: { ...x.billing, email: x.email },
      amountCents: s.course.priceCents,
      currency: s.course.currency,
      description: s.course.title,
      dueDays: x.dueDays,
      ...(x.couponId ? { couponId: x.couponId } : {}),
      locale: s.buyer.locale,
    });
  } catch (err) {
    await failOrder(c.sql, s.o.id, x.orderId);
    c.log.error({ err }, "stripe invoice failed");
    throw providerError(err);
  }
}

/** Keeps the invoice on the order and, with access on booking, gives what was booked now. */
const keepInvoice = (
  c: Commerce,
  s: Sale,
  orderId: string,
  invoice: Awaited<ReturnType<typeof createInvoice>>,
  access: boolean,
) =>
  withTenant(c.sql, { tenantId: s.o.id }, async (tx) => {
    if (s.p.ids.liveSessionId) await lockLive(tx, s.o.id);
    await keepInvoiceOfOrder(tx, orderId, invoice, access);
    if (access)
      return fulfil(tx, { id: orderId, tenantId: s.o.id, userId: s.buyer.id, ...s.p.ids }, "order.booked_on_invoice");
    await audit(tx, {
      tenantId: s.o.id,
      actorId: s.buyer.id,
      action: "order.booked_on_invoice",
      target: `order:${orderId}`,
      details: orderItem(s.p.ids),
    });
    return null;
  });

/**
 * Books on invoice (ADR 0023): an order to pay by transfer within the organisation's days, and a
 * Stripe invoice to the billing address. What was booked opens now (access on booking) or with
 * the invoice.paid webhook. Only with the organisation's own Stripe account.
 */
export async function startInvoice(
  c: Commerce,
  o: Org,
  item: Item,
  buyer: Buyer,
  request: InvoiceRequest,
): Promise<InvoiceBooking> {
  const { billing, voucher: voucherCode, waiver, waiverAcknowledged } = request;
  const w = waiverOf(item, waiver, item.kind === "course" && (await twoStepOf(c.sql, o.id)), waiverAcknowledged);
  const opts = await withTenant(c.sql, { tenantId: o.id }, (tx) => getSettingsRow(tx));
  const stripe = opts?.invoicePayment ? await stripeOf(c, o.id) : null;
  // The invoice comes from the organisation's own Stripe: not while it sells through the marketplace.
  if (!opts?.invoicePayment || stripe?.source !== "organisation")
    throw new HttpError(409, "invoice_unavailable", "this organisation doesn't offer payment on invoice");
  const p = await priced(c, o, item, buyer.id, voucherCode);
  const sale: Sale = { o, course: item, buyer, p, w };
  if (coversAll(sale)) return { orderId: await bookFree(c, sale), access: true, invoiceUrl: null, dueAt: null };
  const couponId = p.offer ? await couponFor(c, o, stripe, p.offer) : undefined;
  const access = opts.invoiceAccess === "booking";
  const dueAt = new Date(Date.now() + opts.invoiceDueDays * 86_400_000);
  const email = billing.email ?? buyer.email;
  const orderId = await openOrder(c, sale, (tx) =>
    insertInvoiceOrder(tx, { ...draftOf(sale, item.priceCents - p.discount), email }, dueAt),
  );
  const invoice = await issueInvoice(c, sale, {
    stripe,
    orderId,
    billing,
    email,
    dueDays: opts.invoiceDueDays,
    couponId,
  });
  const confirm = await keepInvoice(c, sale, orderId, invoice, access);
  if (confirm) void c.confirmPaid(confirm);
  return { orderId, access, invoiceUrl: invoice.hostedUrl, dueAt: dueAt.toISOString() };
}
