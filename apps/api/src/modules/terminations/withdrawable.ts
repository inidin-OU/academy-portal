import { WITHDRAWAL_DAYS, type WithdrawalWaiver } from "@academy/contracts";
import type { Sql } from "../../db/client.js";

/**
 * Until when a consumer can still withdraw from one of their purchases (Art. 9, 14, 16 Consumer Rights
 * Directive; VÕS §§ 53, 56): the date the withdrawal button at the purchase shows, or null for none.
 * The button opens the same signed-in form as My account → My contracts (POST /v1/contracts/terminate),
 * which takes every declaration and passes it on; this only decides where the button is offered, so
 * when in doubt it is offered.
 */

const DAY = 86_400_000;

/** The 14 days from when the contract was made. */
export const withdrawalPeriodEnd = (concluded: Date): Date => new Date(concluded.getTime() + WITHDRAWAL_DAYS * DAY);

/** The date as the views carry it, while it lies ahead. */
const ahead = (until: Date, now: number): string | null => (until.getTime() > now ? until.toISOString() : null);

/**
 * Whether the right for digital content ended with its supply (Art. 16 (m) CRD, ADR 0285): the buyer
 * gave both statements, the express consent and the acknowledgement. A purchase with the single
 * waiver box of before (ADR 0254) keeps the button for its 14 days: one box that bundles both
 * statements is open to the objection that the consent was not given separately.
 */
export const contentWaived = (w: {
  waiverAt: Date | null;
  waiverKind?: WithdrawalWaiver | null;
  waiverTwoStep: boolean;
}): boolean => !!w.waiverAt && w.waiverTwoStep && (w.waiverKind === undefined || w.waiverKind === "content");

/** A business has no consumer right of withdrawal (ADR 0281): its contract is the organisation's plan. */
export async function isConsumer(sql: Sql, accountId: string | null): Promise<boolean> {
  if (!accountId) return false;
  const [a] = await sql<{ tenantId: string | null }[]>`select tenant_id from accounts where id = ${accountId}`;
  return !!a && !a.tenantId;
}

/** A purchase from an organisation (orders): a course, a live session or a mentoring package. */
export interface OrderFacts {
  kind: "course" | "live" | "mentoring";
  status: "pending" | "paid" | "expired" | "refunded" | "failed";
  paymentMethod: "checkout" | "invoice";
  createdAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
  waiverAt: Date | null;
  waiverKind: WithdrawalWaiver | null;
  waiverTwoStep: boolean;
  /** A booking on invoice that already gives access. */
  accessGrantedAt: Date | null;
  /** A live session: when its first date starts or started (null when every date is cancelled). */
  startsAt: Date | null;
  /** A mentoring package: every appointment used and none of them still ahead. */
  performed: boolean;
}

/**
 * - Booked: paid, or booked on invoice (the contract is made at booking, before the payment); never
 *   refunded. The 14 days run from the payment, for a booking on invoice from the booking.
 * - A course (digital content): none once access has started with both statements given.
 * - A live session (a service on a date): until its first date starts, at the latest the 14 days.
 * - A mentoring package (a service): none once every appointment was used and held.
 */
export function orderWithdrawableUntil(o: OrderFacts, now = Date.now()): string | null {
  const invoice = o.paymentMethod === "invoice";
  if (o.refundedAt || !(o.status === "paid" || (o.status === "pending" && invoice))) return null;
  let until = withdrawalPeriodEnd(invoice ? o.createdAt : (o.paidAt ?? o.createdAt));
  if (o.kind === "course") {
    const started = o.status === "paid" || !!o.accessGrantedAt;
    if (started && contentWaived(o)) return null;
  } else if (o.kind === "live") {
    if (o.startsAt && o.startsAt < until) until = o.startsAt;
  } else if (o.performed) return null;
  return ahead(until, now);
}

/** A course on request (course_orders), sold by the platform. */
export interface CourseOrderFacts {
  pay: "points" | "money" | "organisation";
  status: "pending" | "paid" | "started" | "done" | "failed" | "cancelled" | "refunded" | "expired";
  createdAt: Date;
  paidAt: Date | null;
  waiverAt: Date | null;
  waiverTwoStep: boolean;
}

/**
 * Only one paid with money is a contract of its own: one paid with Pro's points is part of Pro, one
 * the organisation pays is the organisation's. Digital content: none once the course is being made
 * (started, done) with both statements given; otherwise the 14 days from the payment.
 */
export function courseOrderWithdrawableUntil(o: CourseOrderFacts, now = Date.now()): string | null {
  if (o.pay !== "money" || !["paid", "started", "done"].includes(o.status)) return null;
  if ((o.status === "started" || o.status === "done") && contentWaived(o)) return null;
  return ahead(withdrawalPeriodEnd(o.paidAt ?? o.createdAt), now);
}

/**
 * A later purchase of course features (course_feature_orders, ADR 0437). Paid with points it is part
 * of Pro (or of a free voucher's points), no contract of its own. Paid with money: digital content,
 * made right after the payment, so none once paid with both statements given; otherwise the 14 days
 * from the payment.
 */
export function featureOrderWithdrawableUntil(
  o: {
    pay: "points" | "money";
    status: "pending" | "paid" | "failed" | "expired" | "refunded";
    createdAt: Date;
    paidAt: Date | null;
    waiverAt: Date | null;
    waiverTwoStep: boolean;
  },
  now = Date.now(),
): string | null {
  if (o.pay !== "money" || o.status !== "paid") return null;
  if (contentWaived(o)) return null;
  return ahead(withdrawalPeriodEnd(o.paidAt ?? o.createdAt), now);
}

/**
 * A course offer bought from an organisation (course_offer_purchases): a single purchase, a bundle or
 * a subscription, digital content. Access starts once it is active: none then with both statements
 * given; otherwise the 14 days from the first payment, or from the purchase while no payment is
 * recorded yet (a subscription's later payments are no new contract).
 */
export function offerWithdrawableUntil(
  p: { status: string; createdAt: Date; firstPaidAt: Date | null; waiverAt: Date | null; waiverTwoStep: boolean },
  now = Date.now(),
): string | null {
  if (p.status !== "active") return null;
  if (contentWaived(p)) return null;
  return ahead(withdrawalPeriodEnd(p.firstPaidAt ?? p.createdAt), now);
}
