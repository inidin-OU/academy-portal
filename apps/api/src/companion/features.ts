/**
 * Course features bought with points or money (ADR 0437). A person's course on request is its base
 * and its features: bought with the course (they ride on the course order) or later, for a course the
 * person owns. Pro pays in points, or with money at its discount; the platform's learners without Pro
 * with money, or with points from a free voucher. Organisations have no points: their courses carry
 * their own price, so features are never sold for an organisation's course here.
 */
import {
  CourseFeaturePrices,
  courseFeatureKeys,
  orderSizes,
  proCourseCents,
  type CourseFeatureCatalogueEntry,
  type CourseFeatureKey,
  type CourseFeatureOffer,
  type CourseFeatureOrderView,
  type CourseFeaturesView,
  type CourseFeatureStatus,
  type OrderCourseFeaturesRequest,
  type OrderSize,
} from "@academy/contracts";
import { premiumActive } from "../auth/premium.js";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { recordAcceptance } from "../legal/acceptances.js";
import { contentStatements } from "../modules/commerce/withdrawal-confirmations.js";
import { featureOrderWithdrawableUntil } from "../modules/terminations/withdrawable.js";
import { offerStripe, providerId } from "../payments/offers-stripe.js";
import type { StripeEvent } from "../payments/stripe.js";
import { vatOfPlatform } from "../payments/vat-note.js";
import { platformStripe } from "../premium/subscriptions.js";
import { balanceOf, coursePricing, grantMonth, spendPoints } from "./orders/points.js";

/** Points given back after their lot ran out stay at least this long. */
export const FEATURE_REFUND_DAYS = 30;

/** The published features, in their order. */
export async function featureCatalogue(sql: Sql | Tx, all = false): Promise<CourseFeatureCatalogueEntry[]> {
  const rows = await sql<
    { key: CourseFeatureKey; prices: unknown; audience: ("pro" | "free")[]; published: boolean; position: number }[]
  >`
    select key, prices, audience, published, position from course_features ${all ? sql`` : sql`where published`} order by position, key`;
  return rows.flatMap((r) => {
    const prices = CourseFeaturePrices.safeParse(r.prices);
    return prices.success && (courseFeatureKeys as readonly string[]).includes(r.key)
      ? [{ ...r, prices: prices.data }]
      : [];
  });
}

/** What the features cost this person for a size: Pro pays money at its discount. */
export function featureOffers(
  catalogue: CourseFeatureCatalogueEntry[],
  size: OrderSize,
  pro: boolean,
  discountPercent: number,
): CourseFeatureOffer[] {
  return catalogue
    .filter((f) => f.audience.includes(pro ? "pro" : "free"))
    .map((f) => {
      const p = f.prices[size];
      return {
        key: f.key,
        points: p.points,
        listCents: p.cents,
        cents: pro ? proCourseCents(p.cents, discountPercent) : p.cents,
      };
    });
}

/** The features of the offer for a course on request: per size, for the companion's order dialog. */
export async function featuresForOffer(sql: Sql | Tx, pro: boolean, discountPercent: number) {
  const catalogue = await featureCatalogue(sql);
  return catalogue
    .filter((f) => f.audience.includes(pro ? "pro" : "free"))
    .map((f) => ({
      key: f.key,
      sizes: orderSizes.map((size) => ({ size, ...pick(featureOffers([f], size, pro, discountPercent)[0]!) })),
    }));
}
const pick = (o: CourseFeatureOffer) => ({ points: o.points, cents: o.cents, listCents: o.listCents });

/** A course's size: the size it was ordered in, else medium (a course made another way). */
export async function courseSize(sql: Sql | Tx, courseId: string): Promise<OrderSize> {
  const [o] = await sql<
    { size: OrderSize }[]
  >`select size from course_orders where course_id = ${courseId} order by created_at desc limit 1`;
  return o?.size ?? "medium";
}

/** The course, if it is the account's own (a course on request it ordered). */
async function ownCourse(sql: Sql | Tx, accountId: string, courseId: string): Promise<{ id: string } | null> {
  const [c] = await sql<
    { id: string }[]
  >`select id from courses where id = ${courseId} and owner_account_id = ${accountId}`;
  return c ?? null;
}

/** What the account has of each feature for the course. */
async function statusesOf(
  sql: Sql | Tx,
  accountId: string,
  courseId: string,
): Promise<Map<CourseFeatureKey, CourseFeatureStatus>> {
  const rows = await sql<{ feature: CourseFeatureKey; status: CourseFeatureStatus }[]>`
    select distinct on (feature) feature, status from course_feature_grants
    where account_id = ${accountId} and course_id = ${courseId}
    order by feature, (status in ('pending', 'ordered', 'ready')) desc, created_at desc`;
  return new Map(rows.map((r) => [r.feature, r.status]));
}

/** How a person may pay: points (Pro, or points left from a voucher), money, or not here. */
async function payOf(
  sql: Sql,
  config: Config,
  accountId: string | null,
): Promise<{ pay: "points" | "money" | "none"; pro: boolean; balance: number | null }> {
  if (!accountId) return { pay: "none", pro: false, balance: null };
  const pro = await premiumActive(sql, accountId);
  if (pro) await grantMonth(sql, accountId);
  const balance = await balanceOf(sql, accountId);
  if (pro || balance > 0) return { pay: "points", pro, balance };
  return { pay: platformStripe(config) ? "money" : "none", pro, balance: null };
}

/** A course's features for its owner: what they have and what they can add. */
export async function courseFeatures(
  sql: Sql,
  config: Config,
  accountId: string | null,
  courseId: string,
): Promise<CourseFeaturesView> {
  const course = accountId ? await ownCourse(sql, accountId, courseId) : null;
  if (!course) throw notFound("course");
  const [size, pricing, catalogue, way] = await Promise.all([
    courseSize(sql, courseId),
    coursePricing(sql),
    featureCatalogue(sql),
    payOf(sql, config, accountId),
  ]);
  const statuses = await statusesOf(sql, accountId!, courseId);
  const offers = featureOffers(catalogue, size, way.pro, pricing.discountPercent);
  // A feature the person already has is shown even when it is no longer sold.
  const extra = [...statuses.keys()].filter((k) => !offers.some((o) => o.key === k));
  const all = [...offers, ...extra.map((key) => ({ key, points: 0, cents: 0, listCents: 0 }))];
  return {
    courseId,
    size,
    pay: way.pay,
    balance: way.balance,
    money: !!platformStripe(config),
    discountPercent: way.pro ? pricing.discountPercent : null,
    currency: "EUR",
    vat: vatOfPlatform(config),
    features: all.map((o) => ({ ...o, status: statuses.get(o.key) ?? null })),
  };
}

/** The features asked for, as the catalogue sells them to this person; refused when one isn't sold or is had already. */
function chosenOffers(
  offers: CourseFeatureOffer[],
  wanted: readonly CourseFeatureKey[],
  had: Map<CourseFeatureKey, CourseFeatureStatus> = new Map(),
): CourseFeatureOffer[] {
  const keys = [...new Set(wanted)];
  return keys.map((k) => {
    const o = offers.find((x) => x.key === k);
    if (!o) throw new HttpError(409, "feature_unavailable", `${k} isn't offered`);
    const s = had.get(k);
    if (s === "pending" || s === "ordered" || s === "ready")
      throw new HttpError(409, "feature_owned", `${k} is already part of this course`);
    return o;
  });
}

// ── Bought with a course on request ──────────────────────────────────────

/**
 * The features that come with a course order, priced for its size and the way it is paid. Called
 * inside the order's transaction: with points each feature is a spend of its own (so one can be given
 * back alone); with money they are line items of the course's checkout.
 */
export async function featuresWithOrder(
  tx: Tx,
  o: {
    orderId: string;
    accountId: string;
    size: OrderSize;
    pay: "points" | "money";
    pro: boolean;
    discountPercent: number;
  },
  wanted: readonly CourseFeatureKey[] | undefined,
): Promise<{ cents: number; lines: { key: CourseFeatureKey; cents: number }[] }> {
  if (!wanted?.length) return { cents: 0, lines: [] };
  const offers = chosenOffers(featureOffers(await featureCatalogue(tx), o.size, o.pro, o.discountPercent), wanted);
  const lines: { key: CourseFeatureKey; cents: number }[] = [];
  for (const f of offers) {
    const [g] = await tx<{ id: string }[]>`
      insert into course_feature_grants (account_id, course_order_id, feature, size, points, cents, status)
      values (${o.accountId}, ${o.orderId}, ${f.key}, ${o.size}, ${o.pay === "points" ? f.points : null}, ${o.pay === "money" ? f.cents : null},
              ${o.pay === "points" ? "ordered" : "pending"})
      returning id`;
    if (o.pay === "points" && f.points > 0 && !(await spendPoints(tx, o.accountId, f.points, o.orderId, g!.id)))
      throw new HttpError(402, "points_short", "not enough course points");
    lines.push({ key: f.key, cents: f.cents });
  }
  return { cents: lines.reduce((s, l) => s + l.cents, 0), lines };
}

/** The course order is paid: its features bought with money are now ordered. */
export async function courseOrderPaid(sql: Sql | Tx, orderId: string): Promise<void> {
  await sql`update course_feature_grants set status = 'ordered' where course_order_id = ${orderId} and status = 'pending'`;
}

/** The course is made: its features name it, and their audio can be made. */
export async function courseOrderDone(sql: Sql | Tx, orderId: string, courseId: string): Promise<void> {
  await sql`update course_feature_grants set course_id = ${courseId} where course_order_id = ${orderId} and course_id is null`;
}

/** The course won't come: its features go back with it (the order's points or payment are refunded whole). */
export async function courseOrderGivenBack(sql: Sql | Tx, orderId: string): Promise<void> {
  await sql`update course_feature_grants set status = 'returned' where course_order_id = ${orderId} and status in ('pending', 'ordered')`;
}

/** Labels of the features at Stripe's checkout. */
export const FEATURE_NAMES: Record<CourseFeatureKey, string> = {
  read_aloud: "Course read aloud",
  audio_narrated: "Course as audio version",
  audio_dialog: "Course as a conversation of two voices",
};

// ── Bought later ─────────────────────────────────────────────────────────

/**
 * Adds features to a course the person owns. Points are taken at once (each feature a spend of its
 * own); money goes through the platform's Stripe Checkout, and the webhook marks the purchase paid.
 * Either way the person agrees first that making it starts at once (ADR 0285).
 */
export async function orderFeatures(
  deps: { sql: Sql; config: Config },
  user: { accountId: string | null; email: string },
  courseId: string,
  body: OrderCourseFeaturesRequest & { waiver: boolean },
  locale: string,
): Promise<{ orderId: string; checkoutUrl: string | null }> {
  const { sql, config } = deps;
  const view = await courseFeatures(sql, config, user.accountId, courseId);
  const accountId = user.accountId!;
  if (view.pay === "none") throw new HttpError(403, "orders_unavailable", "features can't be bought here");
  const pricing = await coursePricing(sql);
  const pro = view.discountPercent !== null;
  const usePoints = view.pay === "points" && body.pay !== "money";
  if (!usePoints && !platformStripe(config)) throw new HttpError(403, "orders_unavailable", "payments aren't set up");
  const statuses = new Map(view.features.flatMap((f) => (f.status ? [[f.key, f.status] as const] : [])));
  const offers = chosenOffers(
    featureOffers(await featureCatalogue(sql), view.size, pro, pricing.discountPercent),
    body.features,
    statuses,
  );
  // Bought with money: made at once, so the express consent and the acknowledgement (ADR 0285). With
  // points it is part of Pro or of a free voucher, no contract of its own, like a course paid with points.
  if (!usePoints) contentStatements(true, body);
  const placed = await sql.begin(async (tx) => {
    if (usePoints) {
      const points = offers.reduce((s, f) => s + f.points, 0);
      const [o] = await tx<{ id: string }[]>`
        insert into course_feature_orders (account_id, course_id, pay, points, status, paid_at)
        values (${accountId}, ${courseId}, 'points', ${points}, 'paid', now()) returning id`;
      for (const f of offers) {
        const [g] = await tx<{ id: string }[]>`
          insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, points, status)
          values (${accountId}, ${courseId}, ${o!.id}, ${f.key}, ${view.size}, ${f.points}, 'ordered') returning id`;
        if (f.points > 0 && !(await spendPoints(tx, accountId, f.points, o!.id, g!.id)))
          throw new HttpError(402, "points_short", "not enough course points");
      }
      return { orderId: o!.id, checkoutUrl: null };
    }
    const cfg = platformStripe(config)!;
    const cents = offers.reduce((s, f) => s + f.cents, 0);
    if (cents < 50) throw new HttpError(409, "amount_too_small", "too little to pay online");
    const [o] = await tx<{ id: string }[]>`
      insert into course_feature_orders (account_id, course_id, pay, amount_cents, currency, waiver_at, waiver_two_step)
      values (${accountId}, ${courseId}, 'money', ${cents}, 'eur', now(), true) returning id`;
    for (const f of offers) {
      await tx`insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, cents, status)
        values (${accountId}, ${courseId}, ${o!.id}, ${f.key}, ${view.size}, ${f.cents}, 'pending')`;
    }
    const metadata = { academy_course_feature_order: o!.id };
    const session = await offerStripe(
      cfg,
      "POST",
      "checkout/sessions",
      {
        mode: "payment",
        line_items: offers.map((f) => ({
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: f.cents,
            product_data: { name: FEATURE_NAMES[f.key] },
            ...(cfg.automaticTax ? { tax_behavior: "inclusive" } : {}),
          },
        })),
        customer_email: user.email,
        client_reference_id: o!.id,
        success_url: `${config.webUrl}/my-courses?features=done`,
        cancel_url: `${config.webUrl}/my-courses`,
        metadata,
        payment_intent_data: { metadata },
        custom_text: { submit: { message: WAIVER_TEXT[locale] ?? WAIVER_TEXT.en! } },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        locale: ["de", "en", "fr", "es", "it", "et"].includes(locale) ? locale : "auto",
        ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
      },
      `course-feature-order-${o!.id}`,
    );
    const url = typeof session.url === "string" && session.url.startsWith("https://") ? session.url : null;
    await tx`update course_feature_orders set checkout_id = ${String(session.id)}, checkout_url = ${url} where id = ${o!.id}`;
    return { orderId: o!.id, checkoutUrl: url };
  });
  await recordAcceptance(sql, {
    accountId,
    kind: "course_feature_order",
    refId: placed.orderId,
    title: "Course features",
    seller: null,
    locale,
    webUrl: config.webUrl,
  });
  return placed;
}

/** At Stripe's pay button: making the feature starts right after payment, which ends the right of withdrawal. */
const WAIVER_TEXT: Record<string, string> = {
  en: "Making it starts right after payment. You agreed that it starts at once and that your right of withdrawal ends when it does.",
  de: "Die Erstellung beginnt gleich nach der Zahlung. Sie haben zugestimmt, dass damit sofort begonnen wird und Ihr Widerrufsrecht damit erlischt.",
  fr: "La création commence juste après le paiement. Vous avez accepté qu’elle commence immédiatement et que votre droit de rétractation s’éteigne alors.",
  es: "La creación empieza justo después del pago. Aceptó que empiece de inmediato y que su derecho de desistimiento termine con ello.",
  it: "La creazione inizia subito dopo il pagamento. Ha accettato che inizi immediatamente e che il Suo diritto di recesso termini con essa.",
  et: "Loomine algab kohe pärast makset. Olete nõustunud, et sellega alustatakse kohe ja et teie taganemisõigus lõpeb sellega.",
};

/** The platform's Stripe events for later purchases of features. Redelivery is harmless. */
export async function applyFeatureEvent(sql: Sql, event: StripeEvent): Promise<string | null> {
  if (!event.type.startsWith("checkout.session.")) return null;
  const obj = event.data.object as {
    id?: string;
    metadata?: Record<string, unknown>;
    payment_status?: string;
    payment_intent?: unknown;
  };
  const order =
    typeof obj.metadata?.academy_course_feature_order === "string" ? obj.metadata.academy_course_feature_order : null;
  if (!order) return null;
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
  await sql.begin(async (tx) => {
    if (paid) {
      const [o] =
        await tx`update course_feature_orders set status = 'paid', paid_at = now(), payment_intent = ${providerId(obj.payment_intent)}
        where id = ${order} and checkout_id = ${obj.id ?? ""} and status = 'pending' returning id`;
      if (o)
        await tx`update course_feature_grants set status = 'ordered' where feature_order_id = ${order} and status = 'pending'`;
    } else if (failed) {
      const [o] =
        await tx`update course_feature_orders set status = ${failed} where id = ${order} and checkout_id = ${obj.id ?? ""} and status = 'pending' returning id`;
      if (o)
        await tx`update course_feature_grants set status = 'returned' where feature_order_id = ${order} and status = 'pending'`;
    }
  });
  return "course features";
}

// ── Made, or given back ───────────────────────────────────────────────────

/** A feature of a course is made: every account's ordered grant of it is ready. */
export async function featureReady(sql: Sql | Tx, courseId: string, feature: CourseFeatureKey): Promise<number> {
  const rows =
    await sql`update course_feature_grants set status = 'ready', ready_at = now() where course_id = ${courseId} and feature = ${feature} and status = 'ordered' returning id`;
  return rows.count;
}

/** Ordered features waiting to be made: a course and a feature each. */
export async function featuresDue(
  sql: Sql | Tx,
  limit = 20,
): Promise<{ courseId: string; feature: CourseFeatureKey }[]> {
  return sql<{ courseId: string; feature: CourseFeatureKey }[]>`
    select distinct course_id, feature from course_feature_grants where status = 'ordered' and course_id is not null order by course_id, feature limit ${limit}`;
}

/**
 * A feature that can't be made goes back, once per grant: its points into their lot while it lasts
 * (else a lot of their own), its money refunded at Stripe for its share. Bought with the course, only
 * the feature goes back; the course stays.
 */
export async function giveFeatureBack(
  deps: { sql: Sql; config: Config; log: { error(obj: unknown, msg?: string): void } },
  grantId: string,
): Promise<void> {
  const { sql, config } = deps;
  const [g] = await sql<
    {
      id: string;
      accountId: string;
      cents: number | null;
      courseOrderId: string | null;
      featureOrderId: string | null;
    }[]
  >`
    update course_feature_grants set status = 'failed' where id = ${grantId} and status = 'ordered'
    returning id, account_id, cents, course_order_id, feature_order_id`;
  if (!g) return;
  await sql.begin(async (tx) => {
    const spends = await tx<{ id: string; lotId: string; points: number; live: boolean }[]>`
      select s.id, s.lot_id, s.points, l.expires_at > now() + interval '1 day' as live
      from course_point_spends s join course_point_lots l on l.id = s.lot_id
      where s.grant_id = ${g.id} and s.refunded_at is null for update of s`;
    for (const s of spends) {
      if (s.live) await tx`update course_point_lots set points_left = points_left + ${s.points} where id = ${s.lotId}`;
      else
        await tx`insert into course_point_lots (account_id, source, source_ref, points_total, points_left, expires_at)
          values (${g.accountId}, 'refund', ${g.id}, ${s.points}, ${s.points}, now() + make_interval(days => ${FEATURE_REFUND_DAYS}))`;
      await tx`update course_point_spends set refunded_at = now() where id = ${s.id}`;
    }
  });
  if (!g.cents) return;
  const [pay] = g.featureOrderId
    ? await sql<
        { intent: string | null }[]
      >`select payment_intent as intent from course_feature_orders where id = ${g.featureOrderId}`
    : await sql<
        { intent: string | null }[]
      >`select payment_intent as intent from course_orders where id = ${g.courseOrderId}`;
  const cfg = platformStripe(config);
  if (!pay?.intent || !cfg) return;
  try {
    await offerStripe(
      cfg,
      "POST",
      "refunds",
      {
        payment_intent: pay.intent,
        amount: g.cents,
        reason: "requested_by_customer",
        metadata: { academy_course_feature: g.id },
      },
      `course-feature-refund-${g.id}`,
    );
  } catch (err) {
    deps.log.error(
      { grant: g.id, err: err instanceof Error ? err.message : String(err) },
      "course feature refund failed; refund it in Stripe",
    );
  }
}

// ── What the person sees of their purchases ─────────────────────────────

/** The features bought with each course order, for the person's list of orders. */
export async function featuresOfOrders(
  sql: Sql | Tx,
  orderIds: string[],
): Promise<Map<string, { key: CourseFeatureKey; status: CourseFeatureStatus }[]>> {
  const out = new Map<string, { key: CourseFeatureKey; status: CourseFeatureStatus }[]>();
  if (!orderIds.length) return out;
  const rows = await sql<{ orderId: string; feature: CourseFeatureKey; status: CourseFeatureStatus }[]>`
    select course_order_id as order_id, feature, status from course_feature_grants where course_order_id = any(${orderIds}::uuid[]) order by created_at`;
  for (const r of rows) out.set(r.orderId, [...(out.get(r.orderId) ?? []), { key: r.feature, status: r.status }]);
  return out;
}

/** The person's later purchases of features, newest first, with the withdrawal each still allows. */
export async function featureOrdersOf(
  sql: Sql | Tx,
  accountId: string,
  consumer: boolean,
): Promise<CourseFeatureOrderView[]> {
  const rows = await sql<
    {
      id: string;
      courseId: string;
      pay: "points" | "money";
      points: number | null;
      amountCents: number | null;
      status: CourseFeatureOrderView["status"];
      createdAt: Date;
      paidAt: Date | null;
      waiverAt: Date | null;
      waiverTwoStep: boolean;
      features: CourseFeatureKey[];
    }[]
  >`
    select o.id, o.course_id, o.pay, o.points, o.amount_cents, o.status, o.created_at, o.paid_at, o.waiver_at, o.waiver_two_step,
      coalesce(array_agg(g.feature order by g.created_at) filter (where g.id is not null), '{}') as features
    from course_feature_orders o left join course_feature_grants g on g.feature_order_id = o.id
    where o.account_id = ${accountId} and o.status <> 'pending'
    group by o.id order by o.created_at desc limit 50`;
  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    features: r.features,
    pay: r.pay,
    points: r.points,
    amountCents: r.amountCents,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    withdrawableUntil: consumer ? featureOrderWithdrawableUntil(r) : null,
  }));
}
