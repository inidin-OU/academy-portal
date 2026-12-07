/**
 * What every part of the Mollie course purchases shares: the request kept before Mollie is called, the amounts with
 * a voucher, the calendar of the periods, the webhook address and metadata, and a payment stored as Mollie gave it.
 */
import { z } from "zod";
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import type { Config } from "../../../config.js";
import type { PlatformKms } from "../../../crypto/kms.js";
import { HttpError } from "../../../errors.js";
import { centsOf, MollieError, type getPayment } from "../../../payments/mollie.js";
import type { PurchaseRow } from "./rows.js";

/** What the Mollie side of the course offers needs: the database, the settings (Mollie's address) and the keys. */
export interface MollieOfferDeps {
  sql: Sql;
  config: Config;
  kms: PlatformKms;
}

/** What the first payment is made with, kept before Mollie is called, so an uncertain call is repeated with the same. */
export interface MollieCheckoutRequest {
  amountCents: number;
  currency: string;
  description: string;
  email: string;
  name: string | null;
  locale: string | null;
  recurring: boolean;
  profileId: string;
  testmode: boolean;
  returnUrl: string;
}

/** An object as Mollie answers it (payments/mollie.ts): read field by field, checked where it matters. */
export type MollieObject = Awaited<ReturnType<typeof getPayment>>;

const providerTime = z.iso.datetime({ offset: true });
/** A paid payment needs the provider's recorded instant before Academy can book it. */
export function paymentTime(payment: MollieObject): Date {
  const instant = providerTime.safeParse(payment.paidAt);
  if (!instant.success) throw new MollieError(502, "paid payment has no valid settlement time");
  return new Date(instant.data);
}

/** Mollie charges a subscription this many days before its period starts, so a direct debit is paid in time. */
export const CHARGE_AHEAD_DAYS = 5;
/** Mollie takes no payment under this on most methods: a voucher leaves at least this much, or all of a bundle is off. */
export const MOLLIE_MINIMUM_CENTS = 100;

/** A day in milliseconds. */
export const DAY = 86_400_000;
/** Mollie's own zone: the zone of the dates it takes and gives (a subscription's startDate). */
export const MOLLIE_TIME_ZONE = "Europe/Amsterdam";
/** The date `n` months or years after `d`, on the same day or the month's last. */
export function addInterval(d: Date, interval: "month" | "year", n: number): Date {
  const r = new Date(d);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + (interval === "year" ? 12 * n : n));
  r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
  return r;
}

/** How many payments an organisation's voucher takes something off: once one, for months as many periods as they cover. */
export const voucherPaymentsOf = (
  v: { duration: "once" | "months"; durationMonths: number | null },
  interval: CourseOfferSnapshot["interval"],
) =>
  interval === "once" || v.duration === "once"
    ? 1
    : interval === "year"
      ? Math.ceil((v.durationMonths ?? 1) / 12)
      : (v.durationMonths ?? 1);

/** The amount of a purchase's payment number `index` (0 the first), with its voucher where it applies. */
export const amountFor = (
  p: Pick<PurchaseRow, "voucherFrom" | "voucherPayments" | "discountCents">,
  s: CourseOfferSnapshot,
  index: number,
) =>
  p.voucherPayments > 0 && index >= p.voucherFrom && index < p.voucherFrom + p.voucherPayments
    ? Math.max(0, s.amountCents - p.discountCents)
    : s.amountCents;

/** A voucher must leave Mollie something to take: at least its minimum, or nothing of a bundle. */
export function assertMollieAmount(s: CourseOfferSnapshot, discountCents: number) {
  const left = s.amountCents - discountCents;
  if (left >= MOLLIE_MINIMUM_CENTS || (left === 0 && s.interval === "once")) return;
  throw new HttpError(400, "voucher_minimum", "this voucher leaves too little to pay online");
}

/** The purchase's own webhook address: Mollie names only the payment, the purchase is in the path. */
export const webhookUrlOf = (config: Config, p: Pick<PurchaseRow, "id" | "tenantId">) =>
  `${config.cell.apiUrl}/v1/payments/mollie/offer-webhook/${p.tenantId}/${p.id}`;
/** The metadata every Mollie object of the purchase carries, checked on every read. */
export const metadataOf = (p: Pick<PurchaseRow, "id" | "tenantId">) => ({
  academy_offer_purchase: p.id,
  academy_tenant: p.tenantId,
});
/** The prefix of a purchase's Checkout id when nothing was to be paid. */
export const FREE = "free-";
/** A subscription's states at Mollie in which it still charges. */
export const RUNNING = ["active", "pending"];

/** Fully refunded or charged back: the period it paid gives no access. A partial refund keeps it (ADR 0065). */
export const refundedOf = (x: MollieObject) => {
  const amount = centsOf(x.amount);
  return (amount > 0 && centsOf(x.amountRefunded) >= amount) || centsOf(x.amountChargedBack) > 0;
};

/** Amount returned or taken back by the bank, limited to the amount originally paid. */
export const reversedCentsOf = (x: MollieObject) =>
  Math.min(centsOf(x.amount), Math.max(0, centsOf(x.amountRefunded) + centsOf(x.amountChargedBack)));

/** Stores one of the purchase's Mollie payments (again: its refund state is updated), with the period it pays. */
export async function recordPayment(
  tx: Tx,
  p: PurchaseRow,
  currency: string,
  x: {
    id: string;
    amountCents: number;
    paidAt: Date;
    refunded: boolean;
    reversedCents: number;
    start: Date | null;
    end: Date | null;
  },
) {
  await tx`insert into course_offer_payments (tenant_id,purchase_id,provider_id,payment_intent_id,amount_cents,currency,period_start,period_end,paid_at,refunded,document_url,reversed_cents)
    values (${p.tenantId},${p.id},${x.id},${x.id},${x.amountCents},${currency},${x.start},${x.end},${x.paidAt},${x.refunded},null,${x.reversedCents})
    on conflict (purchase_id,provider_id) do update set refunded = excluded.refunded, reversed_cents = excluded.reversed_cents,
      paid_at = excluded.paid_at, period_start = excluded.period_start, period_end = excluded.period_end`;
}
