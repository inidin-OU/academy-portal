/**
 * The platform's vouchers (ADR 0222): a percentage or an amount off Pro, an organisation's plan or a
 * course on request, entered when buying or later on a running subscription. A voucher of points
 * (ADR 0437) takes nothing off: a learner redeems it for course points.
 * The rules and redemptions live in Academy; a coupon in the platform's Stripe takes the discount
 * off (once, or for a number of months on a subscription), so tax is on the lower price.
 */
import { createHash } from "node:crypto";
import type { PlatformVoucherKind } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { offerStripe, providerId } from "./offers-stripe.js";
import { keyHintOf } from "./platform-stripe.js";
import type { StripeConfig } from "./stripe.js";

/** A platform voucher as stored, with its rules and its coupon in the platform's Stripe. */
export interface PlatformVoucherRow {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  currency: string | null;
  appliesTo: "all" | PlatformVoucherKind;
  accountId: string | null;
  tenantId: string | null;
  duration: "once" | "months";
  durationMonths: number | null;
  validUntil: Date | null;
  maxRedemptions: number | null;
  note: string;
  stripeCouponId: string | null;
  stripeKeyHint: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  points: number | null;
  pointsDays: number | null;
}

/** Who redeems: a learner's platform account, or an organisation. */
export interface VoucherCustomer {
  accountId: string | null;
  tenantId: string | null;
}

/**
 * Redemptions that count: entered on a running subscription, or with a checkout that is paid, still
 * running, or open for less than the hour Stripe gives it. An expired or failed checkout doesn't.
 */
export const countedSql = (sql: Sql | Tx) => sql`(r.way = 'later' or case r.kind
  when 'premium' then exists (select 1 from premium_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
  when 'organisation_plan' then exists (select 1 from organisation_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
  when 'course_request' then exists (select 1 from course_orders t where t.id = r.target_id and (t.status not in ('pending', 'expired', 'failed') or t.created_at > now() - interval '1 hour'))
  when 'points' then true
  end)`;

const bad = (code: string, message: string) => new HttpError(409, code, message);

/** What a voucher is checked against: the kind of purchase, its price, and who buys. */
export interface VoucherPurchase {
  kind: PlatformVoucherKind;
  amountCents: number;
  currency: string;
  customer: VoucherCustomer;
}

/** A voucher as `platformVoucherFor` reads it, with its redemptions that count, all and the customer's own. */
type CountedVoucher = PlatformVoucherRow & { redeemed: number; mine: number };

/**
 * Throws the 409 that says why the voucher can't be used for this purchase, in this order: unknown, revoked or
 * someone else's, expired, redeemed by the customer, used up, for another purchase, in another currency.
 */
function assertUsable(v: CountedVoucher | undefined, p: VoucherPurchase): asserts v is CountedVoucher {
  const forSomeoneElse =
    v && ((v.accountId && v.accountId !== p.customer.accountId) || (v.tenantId && v.tenantId !== p.customer.tenantId));
  if (!v || v.revokedAt || forSomeoneElse) throw bad("voucher_invalid", "this voucher code isn't valid");
  if (v.validUntil && v.validUntil.getTime() < Date.now()) throw bad("voucher_expired", "this voucher has expired");
  if (v.mine > 0) throw bad("voucher_redeemed", "you have already redeemed this voucher");
  if (v.maxRedemptions !== null && v.redeemed >= v.maxRedemptions)
    throw bad("voucher_used_up", "this voucher has been used up");
  if (v.appliesTo !== "all" && v.appliesTo !== p.kind)
    throw bad("voucher_not_for_this", "this voucher is for something else");
  if (v.amountOffCents !== null && v.currency !== p.currency)
    throw bad("voucher_currency", "this voucher is in another currency");
}

/**
 * The voucher a customer entered and what it takes off this price, or a 409 saying why not:
 * unknown, revoked or expired, someone else's, used up or used by them already, for another
 * purchase, in another currency, or leaving too little to pay.
 */
export async function platformVoucherFor(
  sql: Sql | Tx,
  code: string,
  p: VoucherPurchase,
): Promise<{ voucher: PlatformVoucherRow; discountCents: number }> {
  const [v] = await sql<CountedVoucher[]>`
    select v.*,
      (select count(*) from platform_voucher_redemptions r where r.voucher_id = v.id and ${countedSql(sql)})::int as redeemed,
      (select count(*) from platform_voucher_redemptions r where r.voucher_id = v.id and ${countedSql(sql)}
        and ${p.customer.tenantId ? sql`r.tenant_id = ${p.customer.tenantId}` : sql`r.account_id = ${p.customer.accountId}`})::int as mine
    from platform_vouchers v where v.code = ${code.trim().toUpperCase()}`;
  assertUsable(v, p);
  const discountCents =
    v.percentOff !== null
      ? Math.floor((p.amountCents * v.percentOff) / 100)
      : Math.min(v.amountOffCents!, p.amountCents);
  // All of it may go (Stripe then takes no payment and issues an invoice of 0, for trying a
  // purchase out); otherwise a single purchase keeps at least 50 cents, Stripe's smallest charge.
  // A subscription's payment may go to nothing as well.
  const single = p.kind === "course_request";
  const left = p.amountCents - discountCents;
  if (single && left > 0 && left < 50) throw bad("voucher_minimum", "this voucher leaves too little to pay online");
  return { voucher: v, discountCents };
}

/** Stripe coupons have immutable product restrictions. Reuse a coupon only for the same account and products. */
export async function platformCoupon(
  sql: Sql,
  cfg: StripeConfig,
  v: PlatformVoucherRow,
  products?: string[],
): Promise<string> {
  const scope = products ? `-${createHash("sha256").update(JSON.stringify(products)).digest("hex")}` : "";
  const accountHint = keyHintOf(cfg.secretKey);
  const hint = accountHint + scope;
  if (v.stripeCouponId && v.stripeKeyHint === hint) return v.stripeCouponId;
  const coupon = await offerStripe(
    cfg,
    "POST",
    "coupons",
    {
      name: v.code.slice(0, 40),
      ...(products ? { applies_to: { products } } : {}),
      duration: v.duration === "months" ? "repeating" : "once",
      ...(v.duration === "months" ? { duration_in_months: v.durationMonths } : {}),
      ...(v.percentOff !== null
        ? { percent_off: v.percentOff }
        : { amount_off: v.amountOffCents, currency: v.currency }),
      metadata: { academy_platform_voucher: v.id },
    },
    `platform-coupon-${v.id}-${accountHint.slice(-4)}${scope}`,
  );
  await sql`update platform_vouchers set stripe_coupon_id = ${String(coupon.id)}, stripe_key_hint = ${hint} where id = ${v.id}`;
  return String(coupon.id);
}

/**
 * Redeems a voucher of points (ADR 0437) for a learner's account: a lot of the voucher's points that
 * lasts its days. The same checks as any voucher (valid, theirs, not used up, once each); the guard
 * on the redemptions checks them again under the voucher's lock, so two at once can't both pass.
 */
export async function redeemPointsVoucher(
  sql: Sql,
  accountId: string,
  code: string,
): Promise<{ points: number; expiresAt: string }> {
  return sql.begin(async (tx) => {
    const { voucher } = await platformVoucherFor(tx, code, {
      kind: "points",
      amountCents: 0,
      currency: "eur",
      customer: { accountId, tenantId: null },
    });
    if (voucher.appliesTo !== "points" || !voucher.points || !voucher.pointsDays)
      throw bad("voucher_not_for_this", "this voucher is for something else");
    const [lot] = await tx<{ id: string; expiresAt: Date }[]>`
      insert into course_point_lots (account_id, source, source_ref, points_total, points_left, expires_at)
      values (${accountId}, 'voucher', ${voucher.id}, ${voucher.points}, ${voucher.points}, now() + make_interval(days => ${voucher.pointsDays}))
      returning id, expires_at`;
    await recordRedemption(tx, {
      voucherId: voucher.id,
      kind: "points",
      targetId: lot!.id,
      customer: { accountId, tenantId: null },
      way: "later",
      discountCents: null,
    });
    return { points: voucher.points, expiresAt: lot!.expiresAt.toISOString() };
  });
}

/**
 * Enters a use of a voucher. Its limit and "once per customer" are checked again where the use is recorded, under
 * the voucher's lock: the code checks first and records later, with Stripe calls
 * in between, so two buyers at once could both pass. The check is a function of the portal's (it counts the
 * portal's own orders) that the code calls in the same transaction as the insert; the table is the console's
 * (ADR 0463), where no trigger of the portal's runs. A use it refuses answers 409 voucher_used_up or voucher_redeemed
 * (errors.ts, SQLSTATE AC005).
 */
export async function recordRedemption(
  sql: Sql | Tx,
  r: {
    voucherId: string;
    kind: PlatformVoucherKind;
    targetId: string;
    customer: VoucherCustomer;
    way: "checkout" | "later";
    discountCents: number | null;
  },
) {
  const record = async (tx: Sql | Tx) => {
    await tx`select platform_voucher_use_check(${r.voucherId}, ${r.customer.tenantId}, ${r.customer.accountId})`;
    await tx`insert into platform_voucher_redemptions (voucher_id, kind, target_id, account_id, tenant_id, way, discount_cents)
      values (${r.voucherId}, ${r.kind}, ${r.targetId}, ${r.customer.accountId}, ${r.customer.tenantId}, ${r.way}, ${r.discountCents})`;
  };
  // Outside a transaction the lock would be gone before the insert: one of its own.
  if ("begin" in sql) await sql.begin(record);
  else await record(sql);
}

/** The voucher a subscription runs with now, as its customer and the team see it. */
export async function voucherOnSubscription(sql: Sql | Tx, kind: "premium" | "organisation_plan", targetId: string) {
  const [v] = await sql<
    (Pick<PlatformVoucherRow, "code" | "percentOff" | "amountOffCents" | "currency" | "duration" | "durationMonths"> & {
      since: Date;
    })[]
  >`
    select v.code, v.percent_off, v.amount_off_cents, v.currency, v.duration, v.duration_months, r.created_at as since
    from platform_voucher_redemptions r join platform_vouchers v on v.id = r.voucher_id
    where r.kind = ${kind} and r.target_id = ${targetId} order by r.created_at desc limit 1`;
  if (!v) return null;
  const until =
    v.duration === "months" ? new Date(v.since.getTime() + v.durationMonths! * 30.44 * 86_400_000).toISOString() : null;
  return {
    code: v.code,
    percentOff: v.percentOff,
    amountOffCents: v.amountOffCents,
    currency: v.currency,
    duration: v.duration,
    months: v.durationMonths,
    until,
  };
}

/**
 * A voucher on a running subscription: from its next payment on. A Pro year that turns monthly
 * after its first year runs on a schedule; there the voucher goes on the monthly phase, which
 * holds the next payment.
 */
export async function discountSubscription(
  cfg: StripeConfig,
  subscriptionId: string,
  coupon: string | ((sub: Record<string, any>) => Promise<string>),
): Promise<void> {
  const sub = await offerStripe(cfg, "GET", `subscriptions/${encodeURIComponent(subscriptionId)}`);
  const couponId = typeof coupon === "string" ? coupon : await coupon(sub);
  const scheduleId = providerId(sub.schedule);
  if (!scheduleId) {
    await offerStripe(cfg, "POST", `subscriptions/${encodeURIComponent(subscriptionId)}`, {
      discounts: [{ coupon: couponId }],
    });
    return;
  }
  const schedule = await offerStripe(cfg, "GET", `subscription_schedules/${encodeURIComponent(scheduleId)}`);
  const now = Math.floor(Date.now() / 1000);
  // Past phases can't be changed: only the current one and those to come are sent back.
  const phases = ((schedule.phases ?? []) as Record<string, any>[]).filter(
    (ph) => typeof ph.end_date !== "number" || ph.end_date > now,
  );
  const next = phases.findIndex((ph) => typeof ph.start_date === "number" && ph.start_date > now);
  const kept = phases.map((ph, i) => ({
    items: (ph.items ?? []).map((it: Record<string, any>) => ({
      price: providerId(it.price),
      quantity: it.quantity ?? 1,
    })),
    start_date: ph.start_date,
    end_date: ph.end_date,
    ...(ph.metadata && Object.keys(ph.metadata).length ? { metadata: ph.metadata } : {}),
    ...(ph.automatic_tax?.enabled ? { automatic_tax: { enabled: true } } : {}),
    // The voucher goes on the phase of the next payment; the current one is paid already.
    ...(i === (next < 0 ? phases.length - 1 : next) ? { discounts: [{ coupon: couponId }] } : {}),
  }));
  await offerStripe(cfg, "POST", `subscription_schedules/${encodeURIComponent(scheduleId)}`, {
    end_behavior: schedule.end_behavior ?? "release",
    proration_behavior: "none",
    phases: kept,
  });
}

/** Whether the subscription runs with a discount, now or on a phase to come (one voucher at a time). */
export async function subscriptionDiscounted(cfg: StripeConfig, subscriptionId: string): Promise<boolean> {
  const sub = await offerStripe(cfg, "GET", `subscriptions/${encodeURIComponent(subscriptionId)}`);
  if (Array.isArray(sub.discounts) ? sub.discounts.length > 0 : !!sub.discount) return true;
  const scheduleId = providerId(sub.schedule);
  if (!scheduleId) return false;
  const schedule = await offerStripe(cfg, "GET", `subscription_schedules/${encodeURIComponent(scheduleId)}`);
  const now = Math.floor(Date.now() / 1000);
  return ((schedule.phases ?? []) as Record<string, any>[]).some(
    (ph) => (typeof ph.end_date !== "number" || ph.end_date > now) && (ph.discounts ?? []).length > 0,
  );
}
