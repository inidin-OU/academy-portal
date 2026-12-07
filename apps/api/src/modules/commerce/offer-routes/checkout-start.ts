/**
 * The checkout's transaction in ordered steps: lock and check the offer, then start the purchase at Mollie or Stripe.
 * Its own part because each provider builds its purchase and request differently.
 */
import type { FastifyRequest } from "fastify";
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { getSettingsRow } from "../../../payments/settings.js";
import { voucherFor } from "../vouchers.js";
import { merchant, offeredCoursesAvailable, sellingProvider, type OfferRow, type PurchaseRow } from "../offers.js";
import {
  assertMollieAmount,
  mollieOfferAccount,
  voucherPaymentsOf,
  type MollieCheckoutRequest,
} from "../offers-mollie.js";
import { waiverAtPayButton } from "../confirmation.js";
import { actor, offerCoupon, type OfferRoutesContext } from "./shared.js";

/** What the buyer asked for: the offer, the voucher code and whether the two content statements were given. */
export interface CheckoutInput {
  ctx: OfferRoutesContext;
  req: FastifyRequest;
  id: string;
  code: string | undefined;
  twoStep: boolean;
}

/** The checked offer with its buyer and provider, ready for a new purchase. */
interface CheckoutOrder extends CheckoutInput {
  buyer: Awaited<ReturnType<typeof actor>>;
  s: CourseOfferSnapshot;
  recurring: boolean;
  provider: Awaited<ReturnType<typeof sellingProvider>>;
}

/** Locks the buyer and the offer, checks that it can be bought and finds a purchase already under way. */
async function lockedOffer(tx: Tx, input: CheckoutInput) {
  const { ctx, req, id } = input;
  const buyer = await actor(tx, req);
  await tx`select pg_advisory_xact_lock(hashtextextended(${`course-offer:${req.user.sub}:${id}`},0))`;
  const [offer] = await tx<
    OfferRow[]
  >`select o.* from course_offers o join organisation_profiles profile on profile.tenant_id = o.tenant_id
        where o.id = ${id} and o.status = 'published' and profile.published for share of o`;
  if (!offer) throw notFound("offer");
  if (!(await offeredCoursesAvailable(tx, id))[0])
    throw new HttpError(409, "offer_courses_unavailable", "course unavailable");
  if (
    (
      await tx`select 1 from course_offer_courses where offer_id = ${id} and not course_knowledge_ok(course_id, ${buyer.id}) limit 1`
    )[0]
  )
    throw new HttpError(403, "knowledge_restricted", "the offer contains sources this person may not read");
  const provider = await sellingProvider(tx, req.user.tid, ctx.deps, offer.snapshot.interval);
  const [existing] = await tx<
    PurchaseRow[]
  >`select * from course_offer_purchases where offer_id = ${id} and user_id = ${buyer.id} and status in ('pending','active') for update`;
  return { buyer, offer, provider, existing };
}

/** The purchase's id: one under way is reused, a new one is started with the organisation's provider. */
export async function startPurchase(tx: Tx, input: CheckoutInput) {
  const { buyer, offer, provider, existing } = await lockedOffer(tx, input);
  if (existing?.status === "active")
    throw new HttpError(409, "offer_already_owned", "this offer is already purchased; manage it in purchases");
  if (existing) return existing.id;
  const s = offer.snapshot;
  const recurring = s.interval !== "once";
  const order: CheckoutOrder = { ...input, buyer, s, recurring, provider };
  if (provider === "mollie") return mollieStart(tx, order);
  return stripeStart(tx, order);
}

/** Starts the purchase at Mollie and keeps the request its checkout is opened from. */
async function mollieStart(tx: Tx, order: CheckoutOrder) {
  const { ctx, req, id, code, twoStep, buyer, s, recurring, provider } = order;
  const { deps } = ctx;
  // Mollie on the organisation's own account (ADR 0270): a voucher takes off what it says, Academy changes the subscription for it.
  const account = await mollieOfferAccount(deps, req.user.tid, s.interval);
  const v = code
    ? await voucherFor(
        tx,
        code,
        { kind: "offer", id, priceCents: s.amountCents, currency: s.currency, recurring },
        buyer.id,
      )
    : null;
  if (v) assertMollieAmount(s, v.discountCents);
  const [p] = await tx<
    PurchaseRow[]
  >`insert into course_offer_purchases (tenant_id,offer_id,user_id,payment_provider,stripe_account,stripe_live,
            voucher_id,discount_cents,voucher_at,voucher_from,voucher_payments,waiver_at,waiver_two_step)
          values (${req.user.tid},${id},${buyer.id},'mollie',${account.organizationId},${!account.testmode},
            ${v?.voucher.id ?? null},${v?.discountCents ?? 0},${v ? new Date() : null},0,${v ? voucherPaymentsOf(v.voucher, s.interval) : 0},now(),${twoStep}) returning *`;
  const [who] = await tx<{ name: string | null }[]>`select name from users where id = ${buyer.id}`;
  const request: MollieCheckoutRequest = {
    amountCents: s.amountCents - (v?.discountCents ?? 0),
    currency: s.currency,
    description: s.title,
    email: buyer.email,
    name: who?.name ?? null,
    locale: buyer.locale,
    recurring,
    profileId: account.profileId,
    testmode: account.testmode,
    returnUrl: `${deps.config.webUrl}/purchases?offer=${p!.id}`,
  };
  await tx`update course_offer_purchases set checkout_request = ${tx.json(request as never)} where id = ${p!.id}`;
  await audit(tx, {
    tenantId: req.user.tid,
    actorId: buyer.id,
    action: "course_offer.checkout_started",
    target: `course-offer-purchase:${p!.id}`,
    details: { provider },
  });
  return p!.id;
}

/** Starts the purchase at Stripe and keeps the session request its checkout is opened from. */
async function stripeStart(tx: Tx, order: CheckoutOrder) {
  const { ctx, req, id, code, twoStep, buyer, s, recurring } = order;
  const { deps } = ctx;
  const cfg = await merchant(tx, req.user.tid, deps);
  const settings = (await getSettingsRow(tx))!;
  // The organisation's voucher (ADR 0223): a coupon in its Stripe takes the discount off.
  const v = code
    ? await voucherFor(
        tx,
        code,
        { kind: "offer", id, priceCents: s.amountCents, currency: s.currency, recurring },
        buyer.id,
      )
    : null;
  const couponId = v ? await offerCoupon(tx, cfg, v.voucher, recurring) : null;
  const [p] = await tx<
    PurchaseRow[]
  >`insert into course_offer_purchases (tenant_id,offer_id,user_id,stripe_account,stripe_live,voucher_id,discount_cents,voucher_at,waiver_at,waiver_two_step)
        values (${req.user.tid},${id},${buyer.id},${settings.accountId!},${settings.livemode},${v?.voucher.id ?? null},${v?.discountCents ?? 0},${v ? new Date() : null},now(),${twoStep}) returning *`;
  const metadata = { academy_offer_purchase: p!.id, tenant_id: req.user.tid };
  const request = {
    mode: recurring ? "subscription" : "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: s.currency,
          unit_amount: s.amountCents,
          tax_behavior: "inclusive",
          product_data: {
            name: cfg.invoiceFooter ? `${s.title} · ${cfg.invoiceFooter}` : s.title,
            ...(s.summary ? { description: s.summary.slice(0, 500) } : {}),
          },
          ...(recurring ? { recurring: { interval: s.interval } } : {}),
        },
      },
    ],
    customer_email: buyer.email,
    client_reference_id: p!.id,
    metadata,
    ...(recurring
      ? { subscription_data: { metadata } }
      : {
          payment_intent_data: { metadata },
          invoice_creation: {
            enabled: true,
            ...(cfg.invoiceFooter ? { invoice_data: { footer: cfg.invoiceFooter } } : {}),
          },
        }),
    automatic_tax: { enabled: cfg.automaticTax },
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    expires_at: Math.floor(p!.createdAt.getTime() / 1000) + 3600,
    locale: buyer.locale ?? "auto",
    success_url: `${deps.config.webUrl}/purchases?offer=${p!.id}`,
    cancel_url: `${deps.config.webUrl}/purchases?offer=${p!.id}`,
    ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
    custom_text: { submit: { message: waiverAtPayButton("content", buyer.locale) } },
  };
  await tx`update course_offer_purchases set checkout_request = ${tx.json(request)} where id = ${p!.id}`;
  await audit(tx, {
    tenantId: req.user.tid,
    actorId: buyer.id,
    action: "course_offer.checkout_started",
    target: `course-offer-purchase:${p!.id}`,
  });
  return p!.id;
}
