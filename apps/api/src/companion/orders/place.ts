/**
 * Placing a course order: the checks, then one step per way of paying (organisation, points, money at
 * Stripe's checkout), all in the person's transaction.
 */
import { recordAcceptance } from "../../legal/acceptances.js";
import { factoryRunFor } from "../../billing/runs.js";
import { contentStatements } from "../../modules/commerce/withdrawal-confirmations.js";
import type { CourseFeatureKey, OrderSize } from "@academy/contracts";
import { platformCoupon, platformVoucherFor, recordRedemption } from "../../payments/platform-vouchers.js";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { offerStripe } from "../../payments/offers-stripe.js";
import type { StripeConfig } from "../../payments/stripe.js";
import { platformStripe } from "../../premium/subscriptions.js";
import { asPerson } from "../memory.js";
import { FEATURE_NAMES, featuresWithOrder } from "../features.js";
import { offerFor } from "./offer.js";
import { spendPoints } from "./points.js";

/** What placing one order shares between its steps, built once per call of placeOrder. */
interface Placing {
  sql: Sql;
  config: Config;
  user: Parameters<typeof placeOrder>[1];
  body: Parameters<typeof placeOrder>[2];
  locale: string;
  offer: Awaited<ReturnType<typeof offerFor>>;
  /** The person's own purchase (points or money, not one the organisation pays): its texts are recorded once it exists (ADR 0286). */
  bought: string | null;
}

type Placed = { orderId: string; checkoutUrl: string | null };
type Chosen = Placing["offer"]["sizes"][number];
type Extras = Awaited<ReturnType<typeof featuresWithOrder>>;

/**
 * Places an order for a confirmed wish. Points are taken at once, and an organisation's order is
 * paid by it (the run starts right after); money goes through the platform's Stripe Checkout, and
 * the webhook marks the order paid.
 */
export async function placeOrder(
  deps: { sql: Sql; config: Config },
  user: { tid: string; sub: string; acc?: string; email: string },
  body: {
    wishId: string;
    size: OrderSize;
    waiver: boolean;
    waiverAcknowledged?: boolean | undefined;
    voucher?: string;
    pay?: "points" | "money";
    features?: CourseFeatureKey[] | undefined;
  },
  locale: string,
): Promise<{ orderId: string; checkoutUrl: string | null }> {
  const { sql, config } = deps;
  const offer = await offerFor(sql, config, user);
  if (offer.reason === "month_limit")
    throw new HttpError(429, "month_limit", "the organisation's limit of courses a month is reached");
  if (offer.pay === "none" || (offer.pay !== "organisation" && !offer.accountId))
    throw new HttpError(
      403,
      offer.reason === "unavailable" ? "orders_unavailable" : "requests_off",
      "courses on request aren't offered here",
    );
  const p = { tenantId: user.tid, userId: user.sub };
  const ctx: Placing = { sql, config, user, body, locale, offer, bought: null };
  const placed = await asPerson(sql, p, (tx) => placeIn(ctx, tx));
  if (ctx.bought)
    await recordAcceptance(sql, {
      accountId: offer.accountId,
      kind: "course_order",
      refId: ctx.bought,
      title: "Course on request",
      seller: null,
      locale,
      webUrl: config.webUrl,
    });
  return placed;
}

/** The checks on the wish, then the step for the way the order is paid. */
async function placeIn(ctx: Placing, tx: Tx): Promise<Placed> {
  const { user, body, offer } = ctx;
  const wish = (
    await tx<
      { id: string; status: string }[]
    >`select id, status from companion_wishes where id = ${body.wishId} and user_id = ${user.sub}`
  )[0];
  if (!wish) throw new HttpError(404, "not_found", "wish not found");
  if (wish.status === "open" || wish.status === "dropped")
    throw new HttpError(409, "wish_not_confirmed", "confirm the wish first");
  const [busy] =
    await tx`select 1 from course_orders where wish_id = ${body.wishId} and status in ('pending', 'paid', 'started')`;
  if (busy) throw new HttpError(409, "order_open", "a course for this wish is already on its way");
  if (offer.pay === "organisation") return orderAtOrganisation(ctx, tx);
  const chosen = offer.sizes.find((s) => s.size === body.size)!;
  if (offer.pay === "points" && body.pay !== "money") return orderWithPoints(ctx, tx, chosen);
  if (offer.pay === "points" && !offer.money) throw new HttpError(403, "orders_unavailable", "payments aren't set up");
  return orderWithMoney(ctx, tx, chosen);
}

/** An organisation's order: paid by it at once, so the run starts right after. */
async function orderAtOrganisation(ctx: Placing, tx: Tx): Promise<Placed> {
  const { sql, user, body, offer } = ctx;
  // Organisations have no points and set their own prices: no features are sold with their courses (ADR 0437).
  if (body.features?.length)
    throw new HttpError(409, "feature_unavailable", "features aren't sold for an organisation's courses");
  // The organisation's factory runs this month (ADR 0413): said before the order exists, not when it would start.
  await factoryRunFor(sql, user.tid);
  const [o] = await tx<{ id: string }[]>`
    insert into course_orders (account_id, tenant_id, user_id, wish_id, size, pay, status, paid_at)
    values (${offer.accountId}, ${user.tid}, ${user.sub}, ${body.wishId}, ${body.size}, 'organisation', 'paid', now()) returning id
  `;
  return { orderId: o!.id, checkoutUrl: null };
}

/** Pro paying in points: they are taken at once, in the same transaction as the order. */
async function orderWithPoints(ctx: Placing, tx: Tx, chosen: Chosen): Promise<Placed> {
  const { user, body, offer } = ctx;
  const points = chosen.points;
  const [o] = await tx<{ id: string }[]>`
    insert into course_orders (account_id, tenant_id, user_id, wish_id, size, pay, points, status, paid_at)
    values (${offer.accountId}, ${user.tid}, ${user.sub}, ${body.wishId}, ${body.size}, 'points', ${points}, 'paid', now()) returning id
  `;
  if (!(await spendPoints(tx, offer.accountId!, points, o!.id)))
    throw new HttpError(402, "points_short", "not enough course points");
  // Features with it, each a spend of its own (ADR 0437).
  await featuresWithOrder(
    tx,
    {
      orderId: o!.id,
      accountId: offer.accountId!,
      size: body.size,
      pay: "points",
      pro: offer.discountPercent !== null,
      discountPercent: offer.discountPercent ?? 0,
    },
    body.features,
  );
  ctx.bought = o!.id;
  return { orderId: o!.id, checkoutUrl: null };
}

/** Paying with money: a pending order and the platform's Stripe Checkout for it; the webhook marks it paid. */
async function orderWithMoney(ctx: Placing, tx: Tx, chosen: Chosen): Promise<Placed> {
  const { sql, config, user, body, offer } = ctx;
  // The platform sells it: two separate statements, the express consent and the acknowledgement (ADR 0285).
  contentStatements(true, body);
  const cfg = platformStripe(config)!;
  const cents = chosen.cents;
  // A platform voucher (ADR 0222): its coupon takes the discount off at Stripe's checkout.
  const customer = { accountId: offer.accountId!, tenantId: null };
  const voucher = body.voucher
    ? await platformVoucherFor(sql, body.voucher, {
        kind: "course_request",
        amountCents: cents,
        currency: "eur",
        customer,
      })
    : null;
  const couponId = voucher ? await platformCoupon(sql, cfg, voucher.voucher) : null;
  const [o] = await tx<{ id: string }[]>`
    insert into course_orders (account_id, tenant_id, user_id, wish_id, size, pay, amount_cents, currency, waiver_at, waiver_two_step)
    values (${offer.accountId}, ${user.tid}, ${user.sub}, ${body.wishId}, ${body.size}, 'money', ${cents}, 'eur', now(), true) returning id
  `;
  // Features with it: line items of the same checkout, paid with the course (ADR 0437).
  const extras = await featuresWithOrder(
    tx,
    {
      orderId: o!.id,
      accountId: offer.accountId!,
      size: body.size,
      pay: "money",
      pro: offer.discountPercent !== null,
      discountPercent: offer.discountPercent ?? 0,
    },
    body.features,
  );
  if (extras.cents) await tx`update course_orders set amount_cents = ${cents + extras.cents} where id = ${o!.id}`;
  const tax = cfg.automaticTax ? { tax_behavior: "inclusive" } : {};
  const metadata = { academy_course_order: o!.id };
  const session = await offerStripe(
    cfg,
    "POST",
    "checkout/sessions",
    checkoutSession(ctx, { cfg, orderId: o!.id, cents, extras, tax, metadata, couponId }),
    `course-order-${o!.id}`,
  );
  if (voucher)
    await recordRedemption(sql, {
      voucherId: voucher.voucher.id,
      kind: "course_request",
      targetId: o!.id,
      customer,
      way: "checkout",
      discountCents: voucher.discountCents,
    });
  const url = typeof session.url === "string" && session.url.startsWith("https://") ? session.url : null;
  await tx`update course_orders set checkout_id = ${String(session.id)}, checkout_url = ${url} where id = ${o!.id}`;
  ctx.bought = o!.id;
  return { orderId: o!.id, checkoutUrl: url };
}

/** What the checkout session is made from, besides the order being placed. */
interface CheckoutParts {
  cfg: StripeConfig;
  orderId: string;
  cents: number;
  extras: Extras;
  tax: { tax_behavior?: string };
  metadata: { academy_course_order: string };
  couponId: string | null;
}

/** The Stripe Checkout session's parameters: the course and its features as line items, the waiver at the pay button. */
function checkoutSession(ctx: Placing, s: CheckoutParts): Record<string, unknown> {
  const { config, user, locale } = ctx;
  const { cfg, cents, extras, tax, metadata, couponId } = s;
  return {
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: cents,
          product_data: { name: "Academy course on request" },
          ...tax,
        },
      },
      ...extras.lines
        .filter((l) => l.cents > 0)
        .map((l) => ({
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: l.cents,
            product_data: { name: FEATURE_NAMES[l.key] },
            ...tax,
          },
        })),
    ],
    customer_email: user.email,
    client_reference_id: s.orderId,
    success_url: `${config.webUrl}/mentor?mode=plan&order=done`,
    cancel_url: `${config.webUrl}/mentor?mode=plan`,
    metadata,
    payment_intent_data: { metadata },
    custom_text: { submit: { message: WAIVER_TEXT[locale] ?? WAIVER_TEXT.en! } },
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    locale: ["de", "en", "fr", "es", "it", "et"].includes(locale) ? locale : "auto",
    ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
  };
}

/** At Stripe's pay button: the course is made at once, which ends the right of withdrawal. */
const WAIVER_TEXT: Record<string, string> = {
  en: "Your course is made right after payment. You agreed that it starts at once and that your right of withdrawal ends when it does.",
  de: "Ihr Kurs wird gleich nach der Zahlung erstellt. Sie haben zugestimmt, dass damit sofort begonnen wird und Ihr Widerrufsrecht damit erlischt.",
  fr: "Votre cours est créé juste après le paiement. Vous avez accepté qu’il commence immédiatement et que votre droit de rétractation s’éteigne alors.",
  es: "Su curso se crea justo después del pago. Aceptó que empiece de inmediato y que su derecho de desistimiento termine con ello.",
  it: "Il Suo corso viene creato subito dopo il pagamento. Ha accettato che inizi immediatamente e che il Suo diritto di recesso termini con esso.",
  et: "Teie kursus luuakse kohe pärast makset. Olete nõustunud, et selle loomist alustatakse kohe ja et teie taganemisõigus lõpeb sellega.",
};
