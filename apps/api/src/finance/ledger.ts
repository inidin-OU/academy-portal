/** The platform's payments ledger: what its own Stripe account's webhook says was paid, refunded or failed. */
import type { PlatformPaymentKind, PlatformPaymentStatus } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { StripeEvent } from "../payments/stripe.js";
import { providerId } from "../payments/offers-stripe.js";

/**
 * The platform's payments ledger (ADR 0152): every payment in the platform's own Stripe account,
 * written when its webhook arrives. Subscriptions (Premium, organisation plans) are recorded from
 * their invoices, one-off purchases (courses on request and their features, organisations' sales
 * through the platform's account) from their Checkout sessions, so nothing counts twice. Each
 * row is keyed by its Stripe object; a redelivered or later event updates it.
 */

type Obj = Record<string, any>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const at = (seconds: unknown) => (typeof seconds === "number" ? new Date(seconds * 1000) : new Date());

interface Entry {
  stripeId: string;
  paymentIntent: string | null;
  kind: PlatformPaymentKind;
  accountId: string | null;
  tenantId: string | null;
  email: string | null;
  name: string | null;
  description: string;
  amountCents: number;
  taxCents: number;
  currency: string;
  status: PlatformPaymentStatus;
  invoiceUrl: string | null;
  invoicePdf: string | null;
  live: boolean;
  occurredAt: Date;
  /** A marketplace sale (ADR 0205): its model, the platform's commission and the organisation's share. */
  saleModel?: string | null;
  commissionCents?: number | null;
  shareCents?: number | null;
}

async function save(sql: Sql, e: Entry): Promise<void> {
  await sql`
    insert into platform_payments (stripe_id, payment_intent, kind, account_id, tenant_id, customer_email, customer_name, description,
      amount_cents, tax_cents, currency, status, invoice_url, invoice_pdf, live, occurred_at, sale_model, commission_cents, share_cents)
    values (${e.stripeId}, ${e.paymentIntent}, ${e.kind}, ${e.accountId}, ${e.tenantId}, ${e.email}, ${e.name}, ${e.description},
      ${e.amountCents}, ${e.taxCents}, ${e.currency}, ${e.status}, ${e.invoiceUrl}, ${e.invoicePdf}, ${e.live}, ${e.occurredAt},
      ${e.saleModel ?? null}, ${e.commissionCents ?? null}, ${e.shareCents ?? null})
    on conflict (stripe_id) do update set
      -- What it paid for may only be known later (an invoice before its Checkout was stored).
      kind = case when platform_payments.kind = 'other' then excluded.kind else platform_payments.kind end,
      payment_intent = coalesce(excluded.payment_intent, platform_payments.payment_intent),
      account_id = coalesce(excluded.account_id, platform_payments.account_id),
      tenant_id = coalesce(excluded.tenant_id, platform_payments.tenant_id),
      customer_email = coalesce(excluded.customer_email, platform_payments.customer_email),
      customer_name = coalesce(excluded.customer_name, platform_payments.customer_name),
      amount_cents = excluded.amount_cents, tax_cents = excluded.tax_cents,
      invoice_url = coalesce(excluded.invoice_url, platform_payments.invoice_url),
      invoice_pdf = coalesce(excluded.invoice_pdf, platform_payments.invoice_pdf),
      sale_model = coalesce(excluded.sale_model, platform_payments.sale_model),
      commission_cents = coalesce(excluded.commission_cents, platform_payments.commission_cents),
      share_cents = coalesce(excluded.share_cents, platform_payments.share_cents),
      -- A refund stays a refund; anything else follows the newest event.
      status = case when platform_payments.status = 'refunded' then 'refunded' else excluded.status end,
      occurred_at = excluded.occurred_at, updated_at = now()
  `;
}

/** Whose subscription an invoice is: a learner's Premium or an organisation's plan. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whose subscription an invoice is for. Stripe often sends a new subscription's first invoice before
 * its Checkout completes, when the row doesn't know the subscription's id yet; then the subscription's
 * metadata (set at Checkout, carried on each invoice) names the row.
 */
async function subscriptionOwner(
  sql: Sql,
  subscriptionId: string,
  meta: Obj,
): Promise<{ kind: PlatformPaymentKind; accountId: string | null; tenantId: string | null }> {
  const premiumRow = text(meta.academy_premium),
    planRow = text(meta.academy_org_plan);
  const [premium] = await sql<{ accountId: string | null }[]>`select account_id from premium_subscriptions
    where subscription_id = ${subscriptionId} or id = ${premiumRow && UUID.test(premiumRow) ? premiumRow : null} limit 1`;
  if (premium) return { kind: "premium", accountId: premium.accountId, tenantId: null };
  const [plan] = await sql<{ tenantId: string | null }[]>`select tenant_id from organisation_subscriptions
    where subscription_id = ${subscriptionId} or id = ${planRow && UUID.test(planRow) ? planRow : null} limit 1`;
  if (plan) return { kind: "organisation_plan", accountId: null, tenantId: plan.tenantId };
  return { kind: "other", accountId: null, tenantId: null };
}

/** Who an invoice's payment is from. */
type Owner = { kind: PlatformPaymentKind; accountId: string | null; tenantId: string | null };

/**
 * Whose an invoice is, and its description when it is named apart from its lines; undefined when the invoice is
 * none of the platform's (it is then not booked).
 */
async function invoiceOwner(
  sql: Sql,
  inv: Obj,
  id: string,
): Promise<{ owner: Owner; description: string | null } | undefined> {
  const subscription = providerId(inv.subscription) ?? providerId(inv.parent?.subscription_details?.subscription);
  let owner: Owner;
  let description: string | null = null;
  const addonOrder = text(inv.metadata?.academy_addon_order);
  if (subscription) {
    // The subscription's metadata: on the invoice itself (API 2024-06-20) or under parent (later versions).
    const meta = (inv.subscription_details?.metadata ?? inv.parent?.subscription_details?.metadata ?? {}) as Obj;
    owner = await subscriptionOwner(sql, subscription, meta);
  } else if (addonOrder) {
    // An add-on the platform's team quoted and invoiced from the admin console (ADR 0413).
    const [a] = await sql<
      { tenantId: string | null; addon: string; quantity: number }[]
    >`select tenant_id, addon, quantity from organisation_addon_orders
      where id = ${UUID.test(addonOrder) ? addonOrder : null}`;
    if (!a) return undefined;
    owner = { kind: "organisation_addon", accountId: null, tenantId: a.tenantId };
    // Named like an add-on bought through Checkout, not after whichever of the invoice's lines comes first.
    description = `${a.addon} × ${a.quantity}`;
  } else {
    const [order] = await sql<
      { tenantId: string }[]
    >`select tenant_id from orders where stripe_invoice_id = ${id} and payment_method = 'invoice'`;
    if (!order) return undefined;
    owner = { kind: "organisation_sale", accountId: null, tenantId: order.tenantId };
  }
  return { owner, description };
}

/** An invoice's tax: Stripe's total, or the sum of its tax amounts. */
const invoiceTax = (inv: Obj): number =>
  typeof inv.tax === "number"
    ? inv.tax
    : Array.isArray(inv.total_tax_amounts)
      ? inv.total_tax_amounts.reduce((s: number, t: Obj) => s + num(t.amount), 0)
      : 0;

/** An invoice: subscriptions and organisations' bookings on invoice; one-off Checkout invoices come from their sessions. */
async function fromInvoice(sql: Sql, inv: Obj, status: PlatformPaymentStatus): Promise<boolean> {
  const id = text(inv.id);
  if (!id) return false;
  const found = await invoiceOwner(sql, inv, id);
  if (!found) return false;
  const { owner, description } = found;
  const paidAt = inv.status_transitions?.paid_at;
  const tax = invoiceTax(inv);
  await save(sql, {
    stripeId: id,
    paymentIntent: providerId(inv.payment_intent),
    ...owner,
    email: text(inv.customer_email),
    name: text(inv.customer_name),
    description: description ?? text(inv.lines?.data?.[0]?.description) ?? text(inv.description) ?? "",
    amountCents: status === "paid" ? num(inv.amount_paid) || num(inv.total) : num(inv.amount_due) || num(inv.total),
    taxCents: tax,
    currency: text(inv.currency) ?? "eur",
    status,
    invoiceUrl: text(inv.hosted_invoice_url),
    invoicePdf: text(inv.invoice_pdf),
    live: inv.livemode === true,
    occurredAt: at(status === "paid" && typeof paidAt === "number" ? paidAt : inv.created),
  });
  return true;
}

/** Who paid for a one-off Checkout and what for; a marketplace sale with its shares. */
type SessionOwner = Owner & {
  description: string;
  saleModel?: string | null;
  commissionCents?: number | null;
  shareCents?: number | null;
};

/** What a one-off Checkout bought, from its metadata: course features, a course, an add-on, else a sale. */
async function sessionOwner(sql: Sql, id: string, meta: Obj): Promise<SessionOwner> {
  const features = text(meta.academy_course_feature_order),
    course = text(meta.academy_course_order),
    addon = text(meta.academy_addon_order);
  if (features) {
    // Features bought later for a course on request (ADR 0437).
    const [f] = await sql<{ accountId: string; list: string | null }[]>`
      select o.account_id, string_agg(g.feature, ', ' order by g.created_at) as list
      from course_feature_orders o left join course_feature_grants g on g.feature_order_id = o.id where o.id = ${features} group by o.id`;
    return {
      kind: "course_feature",
      accountId: f?.accountId ?? null,
      tenantId: null,
      description: f ? `Course features (${f.list ?? ""})` : "",
    };
  }
  if (course) {
    const [c] = await sql<
      { accountId: string; tenantId: string; size: string }[]
    >`select account_id, tenant_id, size from course_orders where id = ${course}`;
    return {
      kind: "course_order",
      accountId: c?.accountId ?? null,
      tenantId: c?.tenantId ?? null,
      description: c ? `Course (${c.size})` : "",
    };
  }
  if (addon) {
    // An add-on an organisation bought once (ADR 0413).
    const [a] = await sql<
      { tenantId: string | null; addon: string; quantity: number }[]
    >`select tenant_id, addon, quantity from organisation_addon_orders where id = ${addon}`;
    return {
      kind: "organisation_addon",
      accountId: null,
      tenantId: a?.tenantId ?? null,
      description: a ? `${a.addon}${a.quantity > 1 ? ` × ${a.quantity}` : ""}` : "",
    };
  }
  return saleOwner(sql, id, meta);
}

/** An organisation's sale through the platform's account: the order behind the Checkout, or its metadata. */
async function saleOwner(sql: Sql, id: string, meta: Obj): Promise<SessionOwner> {
  const [o] = await sql<
    {
      tenantId: string;
      title: string | null;
      saleModel: string | null;
      commissionCents: number | null;
      shareCents: number | null;
    }[]
  >`
      select o.tenant_id, coalesce(c.title, o.course_title, l.title) as title, o.sale_model, o.commission_cents, o.share_cents from orders o
        left join courses c on c.id = o.course_id left join live_sessions l on l.id = o.live_session_id
      where o.checkout_session_id = ${id}`;
  if (o)
    return {
      kind: "organisation_sale",
      accountId: null,
      tenantId: o.tenantId,
      description: o.title ?? "",
      saleModel: o.saleModel,
      commissionCents: o.commissionCents,
      shareCents: o.shareCents,
    };
  if (text(meta.academy_offer_purchase) || text(meta.tenant_id))
    return { kind: "organisation_sale", accountId: null, tenantId: text(meta.tenant_id), description: "" };
  return { kind: "other", accountId: null, tenantId: null, description: "" };
}

/** A one-off Checkout session: what it bought, from its metadata or the order behind it. */
async function fromSession(sql: Sql, s: Obj, status: PlatformPaymentStatus): Promise<boolean> {
  const id = text(s.id);
  // Subscriptions are recorded from their invoices.
  if (!id || s.mode === "subscription") return false;
  const meta = (s.metadata ?? {}) as Obj;
  const owner = await sessionOwner(sql, id, meta);
  const details = (s.customer_details ?? {}) as Obj;
  await save(sql, {
    stripeId: id,
    paymentIntent: providerId(s.payment_intent),
    kind: owner.kind,
    accountId: owner.accountId,
    tenantId: owner.tenantId,
    email: text(details.email) ?? text(s.customer_email),
    name: text(details.name),
    description: owner.description,
    amountCents: num(s.amount_total),
    taxCents: num(s.total_details?.amount_tax),
    currency: text(s.currency) ?? "eur",
    status,
    invoiceUrl: null,
    invoicePdf: null,
    live: s.livemode === true,
    occurredAt: at(s.created),
    saleModel: owner.saleModel ?? null,
    commissionCents: owner.commissionCents ?? null,
    shareCents: owner.shareCents ?? null,
  });
  return true;
}

/**
 * Records what an event of the platform's own webhook says about a payment. Never throws: the
 * webhook's real work (granting access, ending subscriptions) must not wait for the books.
 */
export async function recordPlatformPayment(sql: Sql, event: StripeEvent): Promise<void> {
  const obj = event.data.object as Obj;
  await sql`update platform_stripe_state set last_event_at = now(), last_event_type = ${event.type}`;
  switch (event.type) {
    case "invoice.paid":
      await fromInvoice(sql, obj, "paid");
      return;
    case "invoice.payment_failed":
      await fromInvoice(sql, obj, "failed");
      return;
    case "invoice.voided":
    case "invoice.marked_uncollectible":
      await fromInvoice(sql, obj, "void");
      return;
    case "checkout.session.completed":
      // A Checkout of 0 (a voucher for all of it) is booked too, with its invoice of 0.
      if (obj.payment_status === "paid" || obj.payment_status === "no_payment_required")
        await fromSession(sql, obj, "paid");
      return;
    case "checkout.session.async_payment_succeeded":
      await fromSession(sql, obj, "paid");
      return;
    case "checkout.session.async_payment_failed":
      await fromSession(sql, obj, "failed");
      return;
    case "charge.refunded": {
      const intent = providerId(obj.payment_intent);
      if (!intent) return;
      const refunded = num(obj.amount_refunded);
      await sql`
        update platform_payments set refunded_cents = ${refunded}, updated_at = now(),
          status = case when ${refunded} >= amount_cents then 'refunded' else status end
        where payment_intent = ${intent}`;
      return;
    }
  }
}
