/** The platform's Stripe webhook events for course orders and their features: paid, failed or expired. */
import type { Sql } from "../../db/client.js";
import { providerId } from "../../payments/offers-stripe.js";
import type { StripeEvent } from "../../payments/stripe.js";
import { applyFeatureEvent, courseOrderGivenBack, courseOrderPaid } from "../features.js";

/**
 * The platform's Stripe events for course orders (ADR 0148) and later purchases of features (ADR
 * 0437). Paid orders are started by the order worker. Redelivery is harmless.
 */
export async function applyCompanionEvent(
  sql: Sql,
  event: StripeEvent,
  scope: { tenantId: string } | "server",
): Promise<string | null> {
  if (scope !== "server" || !event.type.startsWith("checkout.session.")) return null;
  const obj = event.data.object as {
    id?: string;
    metadata?: Record<string, unknown>;
    payment_status?: string;
    payment_intent?: unknown;
  };
  if (typeof obj.metadata?.academy_course_feature_order === "string") return applyFeatureEvent(sql, event);
  const order = typeof obj.metadata?.academy_course_order === "string" ? obj.metadata.academy_course_order : null;
  if (!order) return null;
  // A voucher for all of it (ADR 0222): Stripe takes no payment and says so; it counts as paid.
  const paid =
    (event.type === "checkout.session.completed" &&
      (obj.payment_status === "paid" || obj.payment_status === "no_payment_required")) ||
    event.type === "checkout.session.async_payment_succeeded";
  const failed =
    event.type === "checkout.session.async_payment_failed"
      ? "failed"
      : event.type === "checkout.session.expired"
        ? "expired"
        : null;
  if (paid) {
    const [o] =
      await sql`update course_orders set status = 'paid', paid_at = now(), payment_intent = ${providerId(obj.payment_intent)} where id = ${order} and checkout_id = ${obj.id ?? ""} and status = 'pending' returning id`;
    if (o) await courseOrderPaid(sql, order);
  } else if (failed) {
    const [o] =
      await sql`update course_orders set status = ${failed} where id = ${order} and checkout_id = ${obj.id ?? ""} and status = 'pending' returning id`;
    if (o) await courseOrderGivenBack(sql, order);
  }
  return "course order";
}
