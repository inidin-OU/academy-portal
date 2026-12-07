/** Course purchases as lists show them: the organisation's for its administrators, or one buyer's own. */
import type { CourseOfferPurchase, CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { offerWithdrawableUntil } from "../../terminations/withdrawable.js";
import type { PurchaseRow } from "./rows.js";

/** The purchase's voucher columns, joined from vouchers. */
type Voucher = {
  vCode: string | null;
  vPercent: number | null;
  vAmount: number | null;
  vCurrency: string | null;
  vDuration: "once" | "months" | null;
  vMonths: number | null;
};
/** A purchase as the list query reads it: the row, its offer's snapshot, the buyer's name, access now, the voucher. */
type ListedPurchase = PurchaseRow & Voucher & { snapshot: CourseOfferSnapshot; buyer: string | null; access: boolean };
/** A payment as the list reads it. */
type ListedPayment = {
  id: string;
  amountCents: number;
  currency: string;
  paidAt: Date;
  refunded: boolean;
  documentUrl: string | null;
};
/** Whose list is being made: the organisation, the buyer (none for administrators) and whether a consumer. */
type ListFor = { organisation: { slug: string; name: string }; userId?: string; consumer: boolean };

/** The voucher the purchase was bought or continued with, as shown; null without one. */
const voucherView = (p: ListedPurchase) =>
  p.vCode
    ? {
        code: p.vCode,
        percentOff: p.vPercent,
        amountOffCents: p.vAmount,
        currency: p.vCurrency,
        duration: p.vDuration ?? "once",
        months: p.vMonths,
      }
    : null;

/** One purchase of the list; an active one without access now shows as expired. */
function purchaseView(p: ListedPurchase, payments: ListedPayment[], list: ListFor): CourseOfferPurchase {
  const { organisation, userId, consumer } = list;
  return {
    id: p.id,
    organisation,
    offer: p.snapshot,
    provider: p.paymentProvider,
    status: p.status === "active" && !p.access ? "expired" : p.status,
    subscriptionStatus: p.subscriptionStatus,
    access: p.access,
    accessUntil: p.accessUntil?.toISOString() ?? null,
    cancelAtPeriodEnd: p.cancelAtPeriodEnd,
    createdAt: p.createdAt.toISOString(),
    syncError: p.syncError,
    ...(!userId ? { buyer: p.buyer } : { checkoutUrl: p.status === "pending" ? p.checkoutUrl : null }),
    payments: payments.map((x) => ({
      ...x,
      paidAt: x.paidAt.toISOString(),
      ...(!p.userId ? { documentUrl: null } : {}),
    })),
    voucher: voucherView(p),
    ...(userId
      ? {
          withdrawableUntil: consumer
            ? offerWithdrawableUntil({ ...p, firstPaidAt: payments.at(-1)?.paidAt ?? null })
            : null,
        }
      : {}),
  };
}

/**
 * Course purchases: all of the organisation's for its administrators, or one buyer's (`userId`), who
 * as a consumer (`consumer`, ADR 0281) also gets until when they may withdraw.
 */
export async function purchaseViews(
  tx: Tx,
  organisation: { slug: string; name: string },
  userId?: string,
  consumer = false,
): Promise<CourseOfferPurchase[]> {
  const rows = await tx<ListedPurchase[]>`
    select p.*,o.snapshot,u.name as buyer, (p.status = 'active' and (o.snapshot->>'interval' = 'once' or exists (
      select 1 from course_offer_payments x where x.purchase_id = p.id and not x.refunded and x.period_start <= now() and x.period_end > now()
    ))) as access,
      v.code as v_code, v.percent_off as v_percent, v.amount_off_cents as v_amount, v.currency as v_currency, v.duration as v_duration, v.duration_months as v_months
    from course_offer_purchases p join course_offers o on o.id = p.offer_id left join users u on u.id = p.user_id left join vouchers v on v.id = p.voucher_id
    where true ${userId ? tx`and p.user_id = ${userId}` : tx``} order by p.created_at desc limit 500`;
  const result: CourseOfferPurchase[] = [];
  for (const p of rows) {
    const payments = await tx<ListedPayment[]>`
      select id,amount_cents,currency,paid_at,refunded,document_url from course_offer_payments where purchase_id = ${p.id} order by paid_at desc`;
    result.push(purchaseView(p, payments, { organisation, userId, consumer }));
  }
  return result;
}
