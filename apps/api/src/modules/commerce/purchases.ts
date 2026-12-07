import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { MyPurchase, PurchaseDocument } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { accountIdOf, memberships } from "../../auth/accounts.js";
import { stripeOfOrder } from "../../payments/settings.js";
import { retrieveCheckoutDocuments, StripeError } from "../../payments/stripe.js";
import { invoiceUrl } from "../../payments/marketplace-invoices.js";
import { isConsumer, orderWithdrawableUntil } from "../terminations/withdrawable.js";

const IdParams = z.object({ id: z.uuid() });

interface PurchaseRow {
  id: string;
  kind: MyPurchase["item"]["kind"];
  title: string;
  amountCents: number;
  currency: string;
  subtotalCents: number | null;
  discountCents: number;
  taxCents: number | null;
  status: MyPurchase["status"];
  createdAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
  invoiceNumber: string | null;
  invoiceUrl: string | null;
  receiptUrl: string | null;
  checkoutSessionId: string | null;
  /** The account the order was taken with (ADR 0200). */
  stripeAccount: "organisation" | "platform";
  dueAt: Date | null;
  paymentMethod: "checkout" | "invoice";
  waiverAt: Date | null;
  waiverKind: "content" | "service" | null;
  waiverTwoStep: boolean;
  accessGrantedAt: Date | null;
  /** A live session: when its first date (of the series) starts or started; null when all are cancelled. */
  startsAt: Date | null;
  /** A mentoring package: every appointment used, none still ahead. */
  performed: boolean;
}

/** A person's orders in one organisation (their membership there), newest first. */
const ordersOf = (tx: Tx, userId: string, id?: string) => tx<PurchaseRow[]>`
  select o.id,
    case when o.course_id is not null or o.course_title is not null then 'course' when o.live_session_id is not null then 'live' else 'mentoring' end as kind,
    coalesce(c.title, o.course_title, s.title, mp.title, '') as title,
    o.amount_cents, o.currency, o.subtotal_cents, o.discount_cents, o.tax_cents, o.status, o.created_at, o.paid_at, o.refunded_at,
    o.invoice_number, o.invoice_url, o.receipt_url, o.checkout_session_id, o.stripe_account, o.due_at,
    o.payment_method, o.waiver_at, o.waiver_kind, o.waiver_two_step, o.access_granted_at,
    (select min(least(x.scheduled_start, coalesce(x.started_at, x.scheduled_start))) from live_sessions x
      where x.status <> 'cancelled' and (x.id = s.id or (s.series_id is not null and x.series_id = s.series_id))) as starts_at,
    coalesce((select p.sessions_used >= p.sessions_total and not exists (
        select 1 from bookings b join live_sessions bs on bs.id = b.live_session_id
        where b.purchase_id = p.id and b.status = 'booked' and bs.status in ('scheduled', 'live'))
      from mentoring_purchases p where p.order_id = o.id), false) as performed
  from orders o
    left join courses c on c.id = o.course_id
    left join live_sessions s on s.id = o.live_session_id
    left join mentoring_packages mp on mp.id = o.mentoring_package_id
  where o.user_id = ${userId} ${id ? tx`and o.id = ${id}` : tx``}
  order by o.created_at desc
`;

const settled = (status: MyPurchase["status"]) => status === "paid" || status === "refunded";

/**
 * Purchases & invoices (ADR 0023): everything a person bought, from every organisation they learn
 * at, with the invoice or receipt for their records (taxes, an employer). Each organisation sells
 * through its own Stripe and issues the invoice there; the platform only shows it, looked up from
 * Stripe the first time it is opened and kept from then on.
 */
export async function purchaseRoutes(
  app: FastifyInstance,
  { sql, keyring, config }: { sql: Sql; keyring: Keyring; config: Config },
) {
  const mine = { preHandler: [app.authenticateAccount] };

  app.get("/v1/me/purchases", mine, async (req): Promise<{ purchases: MyPurchase[] }> => {
    const accountId = await accountIdOf(sql, req.user);
    const purchases: MyPurchase[] = [];
    // The withdrawal button at a purchase is for consumers (ADR 0281); the server decides until when.
    const consumer = await isConsumer(sql, accountId);
    const now = Date.now();
    for (const m of accountId ? await memberships(sql, accountId) : []) {
      // As the buyer: their mentoring package's appointments are only theirs and the mentor's to see.
      const rows = await withTenant(sql, { tenantId: m.tenantId, userId: m.id }, (tx) => ordersOf(tx, m.id));
      for (const r of rows) {
        purchases.push({
          id: r.id,
          organisation: { slug: m.tenantSlug, name: m.tenantName },
          item: { kind: r.kind, title: r.title },
          amountCents: r.amountCents,
          currency: r.currency,
          subtotalCents: r.subtotalCents,
          discountCents: r.discountCents,
          taxCents: r.taxCents,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          paidAt: r.paidAt?.toISOString() ?? null,
          refundedAt: r.refundedAt?.toISOString() ?? null,
          invoiceNumber: r.invoiceNumber,
          dueAt: r.status === "pending" ? (r.dueAt?.toISOString() ?? null) : null,
          // An invoice to pay by transfer can be opened before it is paid: it holds the bank details.
          document:
            (settled(r.status) || (r.status === "pending" && !!r.invoiceUrl)) &&
            (!!r.invoiceUrl || !!r.receiptUrl || !!r.checkoutSessionId),
          withdrawableUntil: consumer ? orderWithdrawableUntil(r, now) : null,
        });
      }
    }
    purchases.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { purchases };
  });

  /** The invoice (Stripe's page with the PDF), else the card receipt, of one of the person's purchases. */
  app.get("/v1/me/purchases/:id/document", mine, async (req): Promise<PurchaseDocument> => {
    const { id } = IdParams.parse(req.params);
    const accountId = await accountIdOf(sql, req.user);
    for (const m of accountId ? await memberships(sql, accountId) : []) {
      const found = await withTenant(
        sql,
        { tenantId: m.tenantId },
        async (tx): Promise<PurchaseDocument | null | undefined> => {
          const [o] = await ordersOf(tx, m.id, id);
          if (!o) return undefined;
          // An invoice Academy issued for a marketplace sale (ADR 0205).
          const academy = settled(o.status) ? await invoiceUrl({ sql, config }, o.id) : null;
          if (academy) return { kind: "invoice", url: academy };
          if (o.invoiceUrl && (settled(o.status) || o.status === "pending"))
            return { kind: "invoice", url: o.invoiceUrl };
          if (!settled(o.status)) throw new HttpError(409, "not_paid", "this purchase isn't paid");
          if (o.receiptUrl && !o.checkoutSessionId) return { kind: "receipt", url: o.receiptUrl };
          const stripe = o.checkoutSessionId
            ? await stripeOfOrder(tx, m.tenantId, keyring, config, o.stripeAccount)
            : null;
          if (!stripe || !o.checkoutSessionId) return o.receiptUrl ? { kind: "receipt", url: o.receiptUrl } : null;
          const docs = await retrieveCheckoutDocuments(stripe, o.checkoutSessionId).catch((err: unknown) => {
            if (err instanceof StripeError)
              throw new HttpError(502, "stripe_unavailable", "Stripe couldn't be reached; try again later");
            throw err;
          });
          await tx`
          update orders set invoice_url = ${docs.invoiceUrl}, receipt_url = ${docs.receiptUrl}, invoice_number = ${docs.invoiceNumber},
            stripe_invoice_id = coalesce(${docs.invoiceId}, stripe_invoice_id), subtotal_cents = coalesce(subtotal_cents, ${docs.subtotalCents}),
            tax_cents = coalesce(tax_cents, ${docs.taxCents})
          where id = ${o.id}
        `;
          if (docs.invoiceUrl) return { kind: "invoice", url: docs.invoiceUrl };
          return docs.receiptUrl ? { kind: "receipt", url: docs.receiptUrl } : null;
        },
      );
      if (found === undefined) continue;
      if (!found) throw new HttpError(404, "no_document", "Stripe has no invoice or receipt for this purchase yet");
      return found;
    }
    throw notFound("purchase");
  });
}
