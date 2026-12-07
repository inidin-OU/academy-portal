import type { KlarnaPayer } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { createCoupon, StripeError, type StripeConfig } from "../../payments/stripe.js";
import type { marketplaceSettings } from "../../payments/marketplace.js";
import * as live from "../live/repo.js";
import { lockLive } from "../live/logistics-common.js";
import type { Commerce } from "./context.js";
import { fulfil } from "./fulfilment.js";
import type { Buyer, Item, Org, Waiver } from "./items.js";
import { insertFreeOrder, pendingSeriesOrder, type OrderDraft } from "./repo.js";
import { accepted } from "./selling.js";
import { keepCoupon, voucherFor } from "./vouchers.js";

// The steps every way of paying for an order shares: the price with the voucher, the order and
// its reservation, the free booking, the Stripe coupon, and what a failed payment request leaves.

/** An offer with the buyer's voucher applied (ADR 0023): which item it is, and what the voucher takes off. */
export async function priced(c: Commerce, o: Org, course: Item, buyerId: string, voucherCode?: string) {
  const ids = {
    courseId: course.kind === "course" ? course.id : null,
    liveSessionId: course.kind === "live" ? course.id : null,
    mentoringPackageId: course.kind === "mentoring" ? course.id : null,
  };
  const offer = voucherCode
    ? await withTenant(c.sql, { tenantId: o.id }, (tx) =>
        voucherFor(
          tx,
          voucherCode,
          { kind: course.kind, id: course.id, priceCents: course.priceCents, currency: course.currency },
          buyerId,
        ),
      )
    : null;
  return { ids, offer, discount: offer?.discountCents ?? 0 };
}
export type Priced = Awaited<ReturnType<typeof priced>>;

/** An order about to be placed: with whom, for what, by whom, at which price, with which waiver. */
export interface Sale {
  o: Org;
  course: Item;
  buyer: Buyer;
  p: Priced;
  w: Waiver;
}

/** A sale on its way to a payment page, and the page the buyer comes back to. */
export interface Checkout extends Sale {
  page: string;
  klarna?: KlarnaPayer;
  /** The marketplace providers the host turned Klarna on for. */
  klarnaVia: Awaited<ReturnType<typeof marketplaceSettings>>["payouts"]["klarna"];
}

/** Whether the voucher takes all of the price. */
export const coversAll = (s: Sale) => !!s.p.offer && s.p.discount >= s.course.priceCents;

const separator = (page: string) => (page.includes("?") ? "&" : "?");
/** Where the buyer comes back to after paying. */
export const successUrl = (page: string, orderId: string) =>
  `${page}${separator(page)}checkout=success&order=${orderId}`;
/** Where the buyer comes back to after cancelling. */
export const cancelUrl = (page: string) => `${page}${separator(page)}checkout=cancelled`;

/** The new order's columns that every way of paying records. */
export const draftOf = (s: Sale, amountCents: number): OrderDraft => ({
  tenantId: s.o.id,
  ids: s.p.ids,
  userId: s.buyer.id,
  amountCents,
  currency: s.course.currency,
  email: s.buyer.email,
  subtotalCents: s.course.priceCents,
  discountCents: s.p.discount,
  voucherId: s.p.offer?.voucher.id ?? null,
  waiver: s.w,
});

/** Validate and reserve in the same transaction, including every remaining series date. */
export async function reserveLivePurchase(tx: Tx, tenantId: string, sessionId: string | null, buyerId: string) {
  if (!sessionId) return;
  await lockLive(tx, tenantId);
  const [buyer] = await tx`select id from users where id=${buyerId} and suspended_at is null and erased_at is null`;
  if (!buyer) throw forbidden();
  const s = await live.getSession(tx, sessionId, buyerId);
  if (!s || s.viewerRemoved || s.invitees) throw notFound("session");
  if (s.viewerRegistered) throw new HttpError(409, "already_registered", "you are registered already");
  if (!["scheduled", "live"].includes(s.status)) throw new HttpError(409, s.status, "this session is closed");
  if (await live.queueHasPriority(tx, s, buyerId))
    throw new HttpError(409, "full", "the next place is reserved for the waitlist");
  const [pending] = await pendingSeriesOrder(tx, s, buyerId);
  if (pending) throw new HttpError(409, "checkout_pending", "finish your existing payment first");
  for (const d of await live.seriesSessions(tx, s)) {
    if (!["scheduled", "live"].includes(d.status)) continue;
    if (d.capacity !== null && (await live.placesTaken(tx, d.id, buyerId)) >= d.capacity)
      throw new HttpError(409, "full", "this session is fully booked");
  }
}

/**
 * Places the order (after reserving a live session's place in the same transaction) and records
 * which texts applied to it; returns its id.
 */
export async function openOrder(c: Commerce, s: Sale, insert: (tx: Tx) => Promise<{ id: string }[]>) {
  const [order] = await withTenant(c.sql, { tenantId: s.o.id }, async (tx) => {
    await reserveLivePurchase(tx, s.o.id, s.p.ids.liveSessionId, s.buyer.id);
    return insert(tx);
  });
  await accepted(c, s.o, s.course, s.buyer, order!.id);
  return order!.id;
}

/** A voucher that takes all of the price: booked and given at once, without any payment. */
export async function bookFree(c: Commerce, s: Sale): Promise<string> {
  const { o, course, p, buyer, w } = s;
  const done = await withTenant(c.sql, { tenantId: o.id }, async (tx) => {
    await reserveLivePurchase(tx, o.id, p.ids.liveSessionId, buyer.id);
    const [order] = await insertFreeOrder(tx, {
      tenantId: o.id,
      ids: p.ids,
      userId: buyer.id,
      currency: course.currency,
      email: buyer.email,
      subtotalCents: course.priceCents,
      discountCents: p.discount,
      voucherId: p.offer!.voucher.id,
      waiver: w,
    });
    return {
      orderId: order!.id,
      confirm: await fulfil(tx, { id: order!.id, tenantId: o.id, userId: buyer.id, ...p.ids }),
    };
  });
  await accepted(c, o, course, buyer, done.orderId);
  if (done.confirm) void c.confirmPaid(done.confirm);
  return done.orderId;
}

/** Books a sale a voucher pays in full and returns the page the buyer goes to. */
export const bookFreeBack = async (c: Commerce, s: Checkout) => successUrl(s.page, await bookFree(c, s));

/** The voucher's coupon in the organisation's Stripe, made once per Stripe account. */
export async function couponFor(
  c: Commerce,
  o: Org,
  stripe: StripeConfig,
  offer: NonNullable<Priced["offer"]>,
): Promise<string> {
  const keyHint = `${stripe.secretKey.slice(0, 8)}…${stripe.secretKey.slice(-4)}`;
  const v = offer.voucher;
  if (v.stripeCouponId && v.stripeKeyHint === keyHint) return v.stripeCouponId;
  const couponId = await createCoupon(stripe, {
    voucherId: v.id,
    name: v.code,
    percentOff: v.percentOff,
    amountOffCents: v.amountOffCents,
    currency: v.currency,
  }).catch((err: unknown) => {
    c.log.error({ err }, "stripe coupon failed");
    throw new HttpError(502, "payment_provider", "the payment provider could not be reached");
  });
  await withTenant(c.sql, { tenantId: o.id }, (tx) => keepCoupon(tx, v.id, couponId, keyHint));
  return couponId;
}

/** A Stripe request for an order failed: the order is marked failed. */
export const failOrder = (sql: Sql, tenantId: string, orderId: string) =>
  withTenant(sql, { tenantId }, (tx) => tx`update orders set status = 'failed' where id = ${orderId}`);

/** What the buyer is told when Stripe refused or could not be reached. */
export const providerError = (err: unknown) =>
  new HttpError(
    502,
    "payment_provider",
    err instanceof StripeError
      ? "the payment provider refused the request"
      : "the payment provider could not be reached",
  );
