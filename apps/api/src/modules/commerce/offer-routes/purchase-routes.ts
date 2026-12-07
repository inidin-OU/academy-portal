/** The buyer's own course purchases across their organisations, and a voucher entered on a running subscription. */
import { RedeemVoucherRequest, type CourseOfferSnapshot } from "@academy/contracts";
import { accountIdOf, memberships } from "../../../auth/accounts.js";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { limit } from "../../../auth/ratelimit.js";
import { discountSubscription, subscriptionDiscounted } from "../../../payments/platform-vouchers.js";
import { voucherFor } from "../vouchers.js";
import { merchant, purchaseViews, type PurchaseRow } from "../offers.js";
import {
  assertMollieAmount,
  linkMollieInvoices,
  reconcileMolliePurchase,
  voucherPaymentsOf,
} from "../offers-mollie.js";
import { isConsumer } from "../../terminations/withdrawable.js";
import { Id, offerCoupon, orgRef, type OfferRoutesContext } from "./shared.js";

/** Registers the list of the account's course purchases, then the voucher on a course subscription. */
export function registerOwnPurchaseRoutes(ctx: OfferRoutesContext) {
  registerPurchaseList(ctx);
  registerSubscriptionVoucher(ctx);
}

/** The account's course purchases in every organisation it belongs to (only the session's one when it acts via one). */
function registerPurchaseList(ctx: OfferRoutesContext) {
  const { app, deps, sql, mine } = ctx;
  app.get("/v1/me/course-offers", mine, async (req) => {
    const accountId = await accountIdOf(sql, req.user);
    const ms = accountId
      ? (await memberships(sql, accountId)).filter((m) => !req.user.via || m.tenantId === req.user.tid)
      : [];
    const purchases = [];
    const consumer = await isConsumer(sql, accountId);
    for (const m of ms)
      purchases.push(
        ...(await withTenant(sql, { tenantId: m.tenantId }, (tx) =>
          purchaseViews(tx, { slug: m.tenantSlug, name: m.tenantName }, m.id, consumer),
        )),
      );
    return { purchases: await linkMollieInvoices(deps, purchases) };
  });
}

/** A voucher entered by the buyer on a running course subscription, at Mollie or at Stripe. */
function registerSubscriptionVoucher(ctx: OfferRoutesContext) {
  const { app, deps, sql, mine } = ctx;
  /** The organisation's voucher on a running course subscription (ADR 0223): it works from the next payment on. */
  app.post("/v1/me/course-offers/:id/voucher", mine, async (req) => {
    const { id } = Id.parse(req.params);
    const { code } = parseBody(RedeemVoucherRequest, req.body);
    await limit(deps.redis, `offer-action:${req.user.sub}`, 60, 60);
    const accountId = await accountIdOf(sql, req.user);
    const [target] = accountId
      ? await sql<{ tenantId: string; userId: string }[]>`select p.tenant_id,p.user_id
      from course_offer_purchases p join users u on u.id = p.user_id where p.id = ${id} and u.account_id = ${accountId}
        and u.erased_at is null and u.suspended_at is null`
      : [];
    if (!target || (req.user.via && target.tenantId !== req.user.tid)) throw notFound("purchase");
    return withTenant(sql, { tenantId: target.tenantId }, async (tx) => {
      const [p] = await tx<
        (PurchaseRow & { snapshot: CourseOfferSnapshot })[]
      >`select p.*, o.snapshot from course_offer_purchases p join course_offers o on o.id = p.offer_id
        where p.id = ${id} and p.user_id = ${target.userId} for update of p`;
      if (!p) throw notFound("purchase");
      if (p.snapshot.interval === "once" || p.status !== "active" || !p.subscriptionId || p.cancelAtPeriodEnd)
        throw new HttpError(
          409,
          "offer_not_subscribed",
          "there is no running course subscription to enter a voucher on",
        );
      // One voucher per course purchase: it is what its redemptions are counted by.
      if (p.voucherId) throw new HttpError(409, "voucher_active", "a voucher already applies to this subscription");
      const v = await voucherFor(
        tx,
        code,
        {
          kind: "offer",
          id: p.offerId,
          priceCents: p.snapshot.amountCents,
          currency: p.snapshot.currency,
          recurring: true,
        },
        target.userId,
      );
      if (p.paymentProvider === "mollie") {
        // From the subscription's next payment on (ADR 0270): Academy changes its amount at Mollie for the voucher's
        // payments.
        assertMollieAmount(p.snapshot, v.discountCents);
        const [counted] = await tx<
          { n: number }[]
        >`select count(*)::int as n from course_offer_payments where purchase_id = ${p.id}`;
        await tx`update course_offer_purchases set voucher_id = ${v.voucher.id}, voucher_at = now(), discount_cents = ${v.discountCents},
          voucher_from = ${Math.max(1, counted?.n ?? 1)}, voucher_payments = ${voucherPaymentsOf(v.voucher, p.snapshot.interval)} where id = ${p.id}`;
        const [fresh] = await tx<PurchaseRow[]>`select * from course_offer_purchases where id = ${p.id}`;
        try {
          await reconcileMolliePurchase(tx, fresh!, deps);
        } catch (err) {
          if (err instanceof HttpError) throw err;
          throw new HttpError(502, "payment_provider", "the payment provider could not be reached");
        }
        await audit(tx, {
          tenantId: target.tenantId,
          actorId: target.userId,
          action: "course_offer.voucher_redeemed",
          target: `course-offer-purchase:${p.id}`,
          details: { voucher: v.voucher.id, provider: "mollie" },
        });
        return {
          ok: true,
          purchases: await linkMollieInvoices(
            deps,
            await purchaseViews(tx, await orgRef(tx), target.userId, await isConsumer(sql, accountId)),
          ),
        };
      }
      const cfg = await merchant(tx, target.tenantId, deps, p);
      try {
        if (await subscriptionDiscounted(cfg, p.subscriptionId))
          throw new HttpError(409, "voucher_active", "a voucher already applies to this subscription");
        await discountSubscription(cfg, p.subscriptionId, await offerCoupon(tx, cfg, v.voucher, true));
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(502, "payment_provider", "the payment provider could not be reached");
      }
      await tx`update course_offer_purchases set voucher_id = ${v.voucher.id}, voucher_at = now() where id = ${p.id}`;
      await audit(tx, {
        tenantId: target.tenantId,
        actorId: target.userId,
        action: "course_offer.voucher_redeemed",
        target: `course-offer-purchase:${p.id}`,
        details: { voucher: v.voucher.id },
      });
      return {
        ok: true,
        purchases: await purchaseViews(tx, await orgRef(tx), target.userId, await isConsumer(sql, accountId)),
      };
    });
  });
}
