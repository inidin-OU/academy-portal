/** What every part of the course offer routes shares: their dependencies, the context and the access helpers. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { can, type Role } from "@academy/contracts";
import { requirePermission } from "../../../auth/plugin.js";
import type { CellDirectory } from "../../../cells/directory.js";
import type { Tx } from "../../../db/client.js";
import { forbidden } from "../../../errors.js";
import { createCoupon, type StripeConfig } from "../../../payments/stripe.js";
import type { OfferDeps } from "../offers.js";
import { keepCoupon, voucherFor } from "../vouchers.js";

/** The route parameter of an offer or a purchase. */
export const Id = z.object({ id: z.uuid() });

/** What the course offer routes are given when they are registered. */
export type OfferRouteDeps = OfferDeps & { directory: CellDirectory; redis: Redis };

/** Built once per registration; the three access options are single objects every route of their kind reuses. */
export function offerRoutesContext(app: FastifyInstance, deps: OfferRouteDeps) {
  const { sql } = deps;
  const signed = { preHandler: [app.authenticate] };
  const mine = { preHandler: [app.authenticateAccount] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  return { app, deps, sql, signed, mine, admins };
}

/** What each group of course offer routes is registered with. */
export type OfferRoutesContext = ReturnType<typeof offerRoutesContext>;

/** The signed-in user, locked for the transaction; with `admin`, only an internal user who manages finance. */
export async function actor(tx: Tx, req: FastifyRequest, admin = false) {
  const [u] = await tx<{ id: string; email: string; locale: string | null; roles: Role[]; external: boolean }[]>`
      select id,email,locale,roles,external from users where id = ${req.user.sub}
        and erased_at is null and suspended_at is null for share`;
  if (!u || (admin && (u.external || !can(u, "manageFinance")))) throw forbidden();
  return u;
}

/** The organisation of the transaction's tenant, by slug and name. */
export const orgRef = async (tx: Tx) => {
  const [org] = await tx<
    { slug: string; name: string }[]
  >`select slug,name from tenants where id = current_setting('app.tenant_id')::uuid`;
  return org!;
};

/**
 * The voucher's coupon in the organisation's own Stripe (ADR 0223), made once per account, with its months on a
 * subscription.
 */
export const offerCoupon = async (
  tx: Tx,
  cfg: StripeConfig,
  v: Awaited<ReturnType<typeof voucherFor>>["voucher"],
  recurring: boolean,
) => {
  // A voucher for months has a coupon of its own for subscriptions; single purchases take the one-time coupon.
  const months = recurring && v.duration === "months" ? v.durationMonths : null;
  const keyHint = `${cfg.secretKey.slice(0, 8)}\u2026${cfg.secretKey.slice(-4)}${months ? "|months" : ""}`;
  if (v.stripeCouponId && v.stripeKeyHint === keyHint) return v.stripeCouponId;
  const couponId = await createCoupon(cfg, {
    voucherId: v.id,
    name: v.code,
    percentOff: v.percentOff,
    amountOffCents: v.amountOffCents,
    currency: v.currency,
    durationMonths: months,
  });
  await keepCoupon(tx, v.id, couponId, keyHint);
  return couponId;
};
