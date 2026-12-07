import type { MarketplaceBalance, MarketplaceEntryView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { commissionOf, marketplaceSettings } from "./marketplace.js";

/**
 * What organisations are owed from marketplace sales (ADR 0205). Each marketplace order
 * keeps the terms it was opened with; once paid, its price splits into the platform's commission
 * and the organisation's share, and the share is an entry in the organisation's
 * balance. The share is the net price less the commission when the platform resells; with agency
 * the organisation is the seller and owes the tax on its invoice, so its share is the gross price
 * less the commission. Refunds take back the share (and the commission, as set). Every entry has a source id,
 * so a redelivered webhook changes nothing. Reached through the owner connection only.
 */

interface PaidOrder {
  id: string;
  tenantId: string;
  amountCents: number;
  taxCents: number | null;
  currency: string;
  paidAt: Date | null;
  commissionBps: number | null;
  commissionFixedCents: number | null;
  commissionCents: number | null;
  shareCents: number | null;
  sessionStart: Date | null;
  /** Stripe paid the organisation its share itself (a direct or destination charge), or Mollie or Viva's ISV took the payment on its account (agency). */
  settled: boolean;
  /** Mollie keeps an application fee on refunds and chargebacks: the commission is never taken back. */
  feeKept: boolean;
  /** The commission was fixed with the payment: Mollie's application fee, Adyen's split and Viva's ISV fee with agency. */
  commissionFixed: boolean;
  /** The organisation sells (agency): its share includes the tax it owes. */
  agency: boolean;
  /** Stripe took the commission as the platform's fee (a direct or destination charge). */
  stripeFee: boolean;
  /** Adyen's refunds follow the payment's split ratio: the commission comes back in proportion. */
  splitRefund: boolean;
  userId: string | null;
  customerEmail: string | null;
}

const order = async (sql: Sql, orderId: string) => {
  const [o] = await sql<PaidOrder[]>`
    select o.id, o.tenant_id, o.amount_cents, o.tax_cents, o.currency, o.paid_at, o.commission_bps, o.commission_fixed_cents,
      o.commission_cents, o.share_cents, l.scheduled_start as session_start,
      (o.stripe_connected_account is not null or o.mollie_organization is not null or o.viva_merchant_id is not null) as settled, o.mollie_organization is not null as fee_kept,
      (o.mollie_organization is not null or (o.payment_provider in ('adyen', 'viva') and o.sale_model = 'agency')) as commission_fixed,
      o.sale_model = 'agency' as agency, o.stripe_connected_account is not null as stripe_fee,
      (o.payment_provider = 'adyen' and o.sale_model = 'agency') as split_refund, o.user_id, o.customer_email
    from orders o left join live_sessions l on l.id = o.live_session_id
    where o.id = ${orderId} and o.stripe_account in ('platform', 'connected') and o.sale_model is not null`;
  return o;
};

/** A paid marketplace order: its commission and share, and the sale in the organisation's balance. */
export async function recordSale(sql: Sql, orderId: string): Promise<void> {
  const o = await order(sql, orderId);
  if (!o) return;
  const m = await marketplaceSettings(sql);
  const tax = o.taxCents ?? 0;
  const net = o.amountCents - tax;
  // Mollie's application fee, Adyen's split and Viva's ISV fee were fixed with the payment: the commission is what they took.
  const commission =
    o.commissionFixed && o.commissionCents !== null
      ? Math.min(net, o.commissionCents)
      : commissionOf(net, { commissionBps: o.commissionBps ?? 0, commissionFixedCents: o.commissionFixedCents ?? 0 });
  const share = (o.agency ? o.amountCents : net) - commission;
  const paidAt = o.paidAt ?? new Date();
  // Available after the hold days, and for a live session not before it takes place.
  const held = new Date(paidAt.getTime() + m.payouts.holdDays * 86_400_000);
  const availableAt = o.sessionStart && o.sessionStart > held ? o.sessionStart : held;
  await sql`update orders set commission_cents = ${commission}, share_cents = ${share} where id = ${o.id} and share_cents is null`;
  await sql`
    insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, tax_cents, net_cents, commission_cents, share_cents, currency, available_at, occurred_at, settled)
    values (${o.tenantId}, ${o.id}, 'sale', ${`sale:${o.id}`}, ${o.amountCents}, ${tax}, ${net}, ${commission}, ${share}, ${o.currency}, ${availableAt}, ${paidAt}, ${o.settled})
    on conflict (source_id) do nothing`;
  // Stripe settled the share with the organisation: shown as paid out at once, never paid again.
  if (o.settled) await settle(sql, o, `settled:${o.id}`, -share);
}

/** The counter-entry of a movement Stripe settled with the organisation itself. */
const settle = (
  sql: Sql,
  o: Pick<PaidOrder, "id" | "tenantId" | "currency">,
  sourceId: string,
  shareCents: number,
) => sql`
  insert into marketplace_entries (tenant_id, order_id, kind, source_id, share_cents, currency, settled)
  values (${o.tenantId}, ${o.id}, ${shareCents < 0 ? "payout" : "adjustment"}, ${sourceId}, ${shareCents}, ${o.currency}, true)
  on conflict (source_id) do nothing`;

/**
 * Whether an order's refunds keep the commission (ADR 0205). By default a refund
 * returns it with all fees; once the buyer, or the organisation's sales, had as many refunds as the
 * limit within its period, further refunds keep it. Decided at the order's first refund and kept
 * with the order, so its later partial refunds go the same way.
 */
export async function refundKeepsCommission(sql: Sql, orderId: string): Promise<boolean> {
  const [o] = await sql<
    { kept: boolean | null; tenantId: string; userId: string | null; customerEmail: string | null }[]
  >`
    select refund_fees_kept as kept, tenant_id, user_id, customer_email from orders where id = ${orderId}`;
  if (!o) return false;
  if (o.kept !== null) return o.kept;
  const m = await marketplaceSettings(sql);
  const { buyer, organisation, days } = m.payouts.refundLimit;
  let kept = m.payouts.refundCommission === "keep";
  if (!kept && (buyer > 0 || organisation > 0)) {
    // Other orders refunded within the period: by this buyer (account, else e-mail) and of this organisation's sales.
    const [c] = await sql<{ byBuyer: number; byOrganisation: number }[]>`
      select count(distinct r.id) filter (where (${o.userId}::uuid is not null and r.user_id = ${o.userId}::uuid)
          or (${o.userId}::uuid is null and ${o.customerEmail}::text is not null and lower(r.customer_email) = lower(${o.customerEmail}::text)))::int as by_buyer,
        count(distinct r.id) filter (where r.tenant_id = ${o.tenantId})::int as by_organisation
      from orders r join marketplace_entries e on e.order_id = r.id and e.kind = 'refund'
      where r.id <> ${orderId} and e.occurred_at > now() - make_interval(days => ${days})`;
    kept = (buyer > 0 && c!.byBuyer >= buyer) || (organisation > 0 && c!.byOrganisation >= organisation);
  }
  const [set] = await sql<{ kept: boolean }[]>`
    update orders set refund_fees_kept = coalesce(refund_fees_kept, ${kept}) where id = ${orderId} returning refund_fees_kept as kept`;
  return set?.kept ?? kept;
}

/**
 * A refund of a marketplace order, by the amount refunded so far (Stripe reports the running
 * total): only what wasn't booked yet is taken back, in proportion to the price. The commission
 * comes back as the provider returned it: `feeReturnedCents` is what Stripe has returned of its fee
 * in all; Mollie keeps its application fee; Adyen's refunds follow the split; otherwise as the
 * order's refunds go (`refundKeepsCommission`).
 */
export async function recordRefund(
  sql: Sql,
  orderId: string,
  refundedCents: number,
  feeReturnedCents?: number,
): Promise<void> {
  const o = await order(sql, orderId);
  if (!o || o.shareCents === null || o.amountCents <= 0) return;
  const [done] = await sql<{ gross: number; commission: number }[]>`
    select coalesce(-sum(gross_cents), 0)::int as gross, coalesce(-sum(commission_cents), 0)::int as commission
    from marketplace_entries where order_id = ${o.id} and kind = 'refund'`;
  const total = Math.min(refundedCents, o.amountCents);
  const gross = total - done!.gross;
  if (gross <= 0) return;
  const ratio = gross / o.amountCents;
  const tax = Math.round((o.taxCents ?? 0) * ratio);
  const net = gross - tax;
  const proportional = Math.round((o.commissionCents ?? 0) * ratio);
  const commission =
    feeReturnedCents !== undefined
      ? Math.max(0, Math.min(o.commissionCents ?? 0, feeReturnedCents) - done!.commission)
      : o.feeKept
        ? 0
        : o.splitRefund
          ? proportional
          : (await refundKeepsCommission(sql, o.id))
            ? 0
            : proportional;
  const share = (o.agency ? gross : net) - commission;
  await sql`
    insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, tax_cents, net_cents, commission_cents, share_cents, currency, settled)
    values (${o.tenantId}, ${o.id}, 'refund', ${`refund:${o.id}:${total}`}, ${-gross}, ${-tax}, ${-net}, ${-commission}, ${-share}, ${o.currency}, ${o.settled})
    on conflict (source_id) do nothing`;
  // A settled sale's refund came out of the organisation's own Stripe balance.
  if (o.settled) await settle(sql, o, `settled-refund:${o.id}:${total}`, share);
}

/** An organisation's balance: held until the hold ends, available, and the total owed. */
export async function balanceOf(sql: Sql, tenantId: string): Promise<MarketplaceBalance> {
  const [b] = await sql<MarketplaceBalance[]>`
    select coalesce(sum(share_cents) filter (where available_at > now()), 0)::int as held_cents,
      coalesce(sum(share_cents) filter (where available_at <= now()), 0)::int as available_cents,
      coalesce(sum(share_cents), 0)::int as total_cents,
      coalesce(sum(commission_cents), 0)::int as commission_cents,
      coalesce(min(currency), 'eur') as currency
    from marketplace_entries where tenant_id = ${tenantId}`;
  return b!;
}

export async function entriesOf(sql: Sql, tenantId: string, limit = 200): Promise<MarketplaceEntryView[]> {
  const rows = await sql<
    (Omit<MarketplaceEntryView, "availableAt" | "occurredAt"> & { availableAt: Date; occurredAt: Date })[]
  >`
    select e.id, e.kind, e.order_id, coalesce(c.title, o.course_title, l.title, p.title) as item, e.gross_cents, e.tax_cents, e.net_cents, e.commission_cents, e.share_cents,
      e.currency, e.available_at, e.occurred_at
    from marketplace_entries e left join orders o on o.id = e.order_id
      left join courses c on c.id = o.course_id left join live_sessions l on l.id = o.live_session_id left join mentoring_packages p on p.id = o.mentoring_package_id
    where e.tenant_id = ${tenantId} order by e.occurred_at desc, e.created_at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, availableAt: r.availableAt.toISOString(), occurredAt: r.occurredAt.toISOString() }));
}

// ── Disputes and claims (ADR 0205) ──

/** How a dispute was booked: against the organisation, carried by the platform, or settled at Stripe. */
export type DisputeBooking = "organisation" | "platform" | "settled" | "none";

/**
 * A dispute on a marketplace order: its share (in proportion to the disputed amount, the commission
 * as for refunds) and, where the organisation bears disputes, Stripe's fee are taken from the
 * organisation's balance. `settled`: the organisation's own Stripe balance already paid it (a direct
 * charge, or a destination charge whose transfer was reversed).
 */
export async function recordDispute(
  sql: Sql,
  orderId: string,
  d: { id: string; amountCents: number; feeCents: number },
  settledAtStripe: boolean,
): Promise<DisputeBooking> {
  const o = await order(sql, orderId);
  if (!o || o.shareCents === null || o.amountCents <= 0) return "none";
  const m = await marketplaceSettings(sql);
  const onOrganisation = settledAtStripe || m.payouts.disputeCostsBy === "organisation";
  if (!onOrganisation) return "platform";
  const ratio = Math.min(1, d.amountCents / o.amountCents);
  const gross = Math.round(o.amountCents * ratio);
  const tax = Math.round((o.taxCents ?? 0) * ratio);
  const net = gross - tax;
  // Stripe returns no fee on a dispute and Mollie keeps its application fee: the commission stays then.
  const commission =
    m.payouts.refundCommission === "proportional" && !o.feeKept && !o.stripeFee
      ? Math.round((o.commissionCents ?? 0) * ratio)
      : 0;
  const share = -((o.agency ? gross : net) - commission) - d.feeCents;
  const settled = o.settled && settledAtStripe;
  await sql`
    insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, tax_cents, net_cents, commission_cents, share_cents, currency, settled)
    values (${o.tenantId}, ${o.id}, 'dispute', ${`dispute:${d.id}`}, ${-gross}, ${-tax}, ${-net}, ${-commission}, ${share}, ${o.currency}, ${settled})
    on conflict (source_id) do nothing`;
  if (settled) await settle(sql, o, `settled-dispute:${d.id}`, -share);
  return settled ? "settled" : "organisation";
}

/**
 * A dispute won: what it took is credited back. Settled at Stripe for a direct charge (Stripe
 * returns it to the organisation's account); otherwise the next payout run pays it.
 */
export async function recordDisputeWon(sql: Sql, disputeId: string, direct: boolean): Promise<boolean> {
  const [e] = await sql<
    {
      tenantId: string;
      orderId: string | null;
      shareCents: number;
      currency: string;
      grossCents: number;
      taxCents: number;
      netCents: number;
      commissionCents: number;
    }[]
  >`
    select tenant_id, order_id, share_cents, currency, gross_cents, tax_cents, net_cents, commission_cents from marketplace_entries where source_id = ${`dispute:${disputeId}`}`;
  if (!e) return false;
  const settled = direct;
  const rows = await sql`
    insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, tax_cents, net_cents, commission_cents, share_cents, currency, settled)
    values (${e.tenantId}, ${e.orderId}, 'dispute_won', ${`dispute_won:${disputeId}`}, ${-e.grossCents}, ${-e.taxCents}, ${-e.netCents}, ${-e.commissionCents}, ${-e.shareCents}, ${e.currency}, ${settled})
    on conflict (source_id) do nothing`;
  if (settled && rows.count > 0 && e.orderId)
    await settle(
      sql,
      { id: e.orderId, tenantId: e.tenantId, currency: e.currency },
      `settled-dispute-won:${disputeId}`,
      e.shareCents,
    );
  return rows.count > 0;
}
