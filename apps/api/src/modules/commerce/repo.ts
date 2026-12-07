import type postgres from "postgres";
import type { Locale, OrderView, WithdrawalWaiver } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import type { MarketplaceTerms } from "../../payments/marketplace.js";
import type { checkoutAmounts } from "../../payments/stripe.js";
import type * as live from "../live/repo.js";
import type { Org, OrderIds, PackageRow, PaidOrder, Waiver } from "./items.js";

// The SQL of the commerce area: orders, their buyers and what a payment event looks them up by.

type Fragment = postgres.PendingQuery<postgres.Row[]>;
type OrderStatus = OrderView["status"];

/** The organisation of the signed-in person's session, with the person's language. */
export const orgOfBuyer = (sql: Sql, user: { tid: string; sub: string }) => sql<(Org & { locale: string | null })[]>`
      select t.id, t.slug, t.name, u.locale from tenants t join users u on u.tenant_id = t.id where t.id = ${user.tid} and u.id = ${user.sub}
    `;

/** An active mentoring package of the organisation, with its mentor's name. */
export async function bookablePackage(sql: Sql, tenantId: string, id: string): Promise<PackageRow | undefined> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<PackageRow[]>`
      select p.id, p.mentor_id, p.title, p.description, p.price_cents, p.currency, u.name as mentor_name
      from mentoring_packages p join users u on u.id = p.mentor_id where p.id = ${id} and p.active
    `,
  );
  return row;
}

/** Whether the person has an active place in the session. */
export async function activeRegistration(sql: Sql, tenantId: string, sessionId: string, userId: string) {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx`
      select 1 from live_registrations where session_id = ${sessionId} and user_id = ${userId} and status = 'active'
    `,
  );
  return row !== undefined;
}

/**
 * An open order of the buyer for the session or its series: on invoice, or for a series with a
 * waitlist, or one started within the hour.
 */
export const pendingSeriesOrder = (tx: Tx, s: live.SessionRecord, buyerId: string) => tx`
      select 1 from orders o join live_sessions d on d.id=o.live_session_id
      where coalesce(d.series_id,d.id)=${s.seriesId ?? s.id} and o.user_id=${buyerId} and o.status='pending'
      and (${s.waitlistEnabled} or o.payment_method='invoice' or o.created_at>now()-interval '1 hour') limit 1`;

/** A registered person as the registration mail addresses them. */
export const registrantOf = (tx: Tx, userId: string) => tx<
  { id: string; email: string; name: string; locale: Locale | null; organisation: string }[]
>`
        select u.id, u.email, u.name, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id where u.id = ${userId}
      `;

/** The language the signed-in person reads documents in. */
export const localeOfUser = (sql: Sql, userId: string) =>
  sql<{ locale: Locale | null }[]>`select locale from users where id = ${userId}`;

// ── New orders ──────────────────────────────────────────────────────────────

/** What every new order records: whose it is, what for, its price with the voucher, and the waiver. */
export interface OrderDraft {
  tenantId: string;
  ids: OrderIds;
  userId: string;
  amountCents: number;
  currency: string;
  email: string;
  subtotalCents: number;
  discountCents: number;
  voucherId: string | null;
  waiver: Waiver;
}

/** An order a voucher pays in full: paid and given at once. */
export const insertFreeOrder = (tx: Tx, d: Omit<OrderDraft, "amountCents"> & { voucherId: string }) => tx<
  { id: string }[]
>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email,
                            subtotal_cents, discount_cents, tax_cents, voucher_id, status, paid_at, access_granted_at, waiver_at, waiver_kind, waiver_two_step)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, 0, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, 0, ${d.voucherId}, 'paid', now(), now(), ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep})
        returning id
      `;

/** An order paid on the organisation's own Viva account (ADR 0271). */
export const insertOwnVivaOrder = (tx: Tx, d: OrderDraft) => tx<{ id: string }[]>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, payment_provider)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, 'organisation', 'viva')
        returning id
      `;

/** An order paid on the organisation's own Adyen account (ADR 0273). */
export const insertOwnAdyenOrder = (tx: Tx, d: OrderDraft) => tx<{ id: string }[]>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, payment_provider)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, 'organisation', 'adyen')
        returning id
      `;

/** A marketplace order paid through Viva, with its terms and commission. */
export const insertVivaOrder = (tx: Tx, d: OrderDraft, t: MarketplaceTerms, commission: number | null) => tx<
  { id: string }[]
>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, sale_model, payment_provider, commission_bps, commission_fixed_cents, commission_cents)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, 'platform', ${t.saleModel}, 'viva', ${t.commissionBps}, ${t.commissionFixedCents}, ${commission})
        returning id
      `;

/** A marketplace order paid through Adyen, with its terms and commission. */
export const insertAdyenOrder = (tx: Tx, d: OrderDraft, t: MarketplaceTerms, commission: number | null) => tx<
  { id: string }[]
>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, sale_model, payment_provider, commission_bps, commission_fixed_cents, commission_cents)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, 'platform', ${t.saleModel}, 'adyen', ${t.commissionBps}, ${t.commissionFixedCents}, ${commission})
        returning id
      `;

/** A marketplace order paid through Mangopay, with its terms. */
export const insertMangopayOrder = (tx: Tx, d: OrderDraft, t: MarketplaceTerms) => tx<{ id: string }[]>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, sale_model, payment_provider, commission_bps, commission_fixed_cents)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, 'platform', ${t.saleModel}, 'mangopay', ${t.commissionBps}, ${t.commissionFixedCents})
        returning id
      `;

/** How a Mollie order is taken: on whose account, on which terms, the fee and the Mollie organisation. */
export interface MollieOrder {
  account: "organisation" | "connected" | "platform";
  terms: MarketplaceTerms | null;
  fee: number | null;
  organization: string | null;
}

/** An order paid through Mollie, in the marketplace or on the organisation's own account (ADR 0268). */
export const insertMollieOrder = (tx: Tx, d: OrderDraft, m: MollieOrder) => tx<{ id: string }[]>`
        insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step,
                            stripe_account, sale_model, payment_provider, commission_bps, commission_fixed_cents, commission_cents, mollie_organization)
        values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
                ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep},
                ${m.account}, ${m.terms?.saleModel ?? null}, 'mollie', ${m.terms?.commissionBps ?? null}, ${m.terms?.commissionFixedCents ?? null}, ${m.fee},
                ${m.organization})
        returning id
      `;

/** How a Stripe order is taken: on whose account, on which marketplace terms, and the connected account. */
export interface StripeOrder {
  account: string;
  terms: MarketplaceTerms | null;
  connectedAccount: string | null;
}

/** An order paid with Stripe Checkout, on the organisation's account or the platform's (ADR 0200, 0205). */
export const insertStripeOrder = (tx: Tx, d: OrderDraft, s: StripeOrder) => tx<{ id: string }[]>`
      insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, subtotal_cents, discount_cents, voucher_id, waiver_at, waiver_kind, waiver_two_step, stripe_account,
                          sale_model, payment_provider, commission_bps, commission_fixed_cents, stripe_connected_account)
      values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
              ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep}, ${s.account},
              ${s.terms?.saleModel ?? null}, ${s.terms ? "stripe" : null}, ${s.terms?.commissionBps ?? null}, ${s.terms?.commissionFixedCents ?? null}, ${s.connectedAccount})
      returning id
    `;

/** An order booked on invoice, due on the given day (ADR 0023). */
export const insertInvoiceOrder = (tx: Tx, d: OrderDraft, dueAt: Date) => tx<{ id: string }[]>`
      insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email,
                          subtotal_cents, discount_cents, voucher_id, payment_method, due_at, waiver_at, waiver_kind, waiver_two_step)
      values (${d.tenantId}, ${d.ids.courseId}, ${d.ids.liveSessionId}, ${d.ids.mentoringPackageId}, ${d.userId}, ${d.amountCents}, ${d.currency}, ${d.email},
              ${d.subtotalCents}, ${d.discountCents}, ${d.voucherId}, 'invoice', ${dueAt}, ${d.waiver.at}, ${d.waiver.kind}, ${d.waiver.twoStep})
      returning id
    `;

/** The Stripe invoice of an order booked on invoice, and whether its access opened on booking. */
export const keepInvoiceOfOrder = (
  tx: Tx,
  orderId: string,
  invoice: { id: string; number: string | null; hostedUrl: string | null },
  access: boolean,
) => tx`
        update orders set stripe_invoice_id = ${invoice.id}, invoice_number = ${invoice.number}, invoice_url = ${invoice.hostedUrl},
          access_granted_at = ${access ? new Date() : null}
        where id = ${orderId}
      `;

/** The organisation's latest 500 orders, with what each was for and who bought it. */
export const recentOrders = (tx: Tx) => tx<
  {
    id: string;
    courseId: string | null;
    liveSessionId: string | null;
    courseTitle: string;
    buyer: string | null;
    email: string | null;
    amountCents: number;
    currency: string;
    status: OrderStatus;
    createdAt: Date;
    paidAt: Date | null;
    waiverAt: Date | null;
    waiverKind: WithdrawalWaiver | null;
    waiverTwoStep: boolean;
  }[]
>`
      select o.id, o.course_id, o.live_session_id, coalesce(c.title, o.course_title, s.title, mp.title) as course_title, u.name as buyer, o.customer_email as email,
             o.amount_cents, o.currency, o.status, o.created_at, o.paid_at, o.waiver_at, o.waiver_kind, o.waiver_two_step
      from orders o left join courses c on c.id = o.course_id left join live_sessions s on s.id = o.live_session_id
        left join mentoring_packages mp on mp.id = o.mentoring_package_id left join users u on u.id = o.user_id
      order by o.created_at desc
      limit 500
    `;

// ── Orders a Stripe event is about (`inScope`: the account whose secret signed it) ──

/** The order of a Checkout Session. */
export async function orderOfSession(sql: Sql, sessionId: string, inScope: Fragment) {
  const [o] = await sql<PaidOrder[]>`
        select id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id from orders where checkout_session_id = ${sessionId} ${inScope}
      `;
  return o;
}

/** The order booked on invoice that an invoice event is about. */
export const orderOfInvoice = (sql: Sql, invoiceId: string, inScope: Fragment) => sql<
  (PaidOrder & { accessGrantedAt: Date | null })[]
>`
      select id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, access_granted_at
      from orders where stripe_invoice_id = ${invoiceId} and payment_method = 'invoice' ${inScope}
    `;

/** The order a payment (its payment intent) paid. */
export const orderOfPayment = (sql: Sql, paymentIntent: string, inScope: Fragment) => sql<PaidOrder[]>`
          select id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id from orders where payment_intent_id = ${paymentIntent} ${inScope}
        `;

/** A disputed marketplace order: on whose account it was charged, and what it booked. */
export const disputedOrder = (sql: Sql, paymentIntent: string, inScope: Fragment) => sql<
  {
    id: string;
    stripeAccount: string;
    destination: string | null;
    commissionCents: number | null;
    shareCents: number | null;
  }[]
>`
          select id, stripe_account, stripe_connected_account as destination, commission_cents, share_cents from orders where payment_intent_id = ${paymentIntent} ${inScope}`;

/** Marks a Checkout order paid, with what Stripe charged; only from an open state. */
export const markOrderPaid = (
  tx: Tx,
  orderId: string,
  paymentIntent: string | null,
  amounts: ReturnType<typeof checkoutAmounts>,
) => tx`
          update orders set status = 'paid', paid_at = now(), payment_intent_id = coalesce(${paymentIntent}, payment_intent_id),
            amount_cents = coalesce(${amounts.totalCents}, amount_cents),
            subtotal_cents = coalesce(${amounts.subtotalCents}, subtotal_cents), discount_cents = ${amounts.discountCents},
            tax_cents = coalesce(${amounts.taxCents}, tax_cents), stripe_invoice_id = coalesce(${amounts.invoiceId}, stripe_invoice_id)
          where id = ${orderId} and status in ('pending', 'expired', 'failed')
        `;

/** Marks an order booked on invoice paid, with what the invoice took; only from an open state. */
export const markInvoicePaid = (tx: Tx, orderId: string, amountPaid: number | null, tax: number | null) => tx`
            update orders set status = 'paid', paid_at = now(),
              amount_cents = coalesce(${amountPaid}, amount_cents),
              tax_cents = coalesce(${tax}, tax_cents)
            where id = ${orderId} and status in ('pending', 'failed')
          `;
