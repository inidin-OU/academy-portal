"use client";
/** Courses on request: the offer for a confirmed wish (size, features, how it is paid) and my orders. */
import Link from "next/link";
import { VoucherInput } from "@/components/platform-voucher";
import { useEffect, useState } from "react";
import type {
  CourseFeatureKey,
  CourseFeatureOrderView,
  CourseOfferView,
  CourseOrderView,
  LearningWishView,
  OrderSize,
} from "@academy/contracts";
import { FeatureChoices, featuresTotal } from "./course-features";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "./ui";
import { NO_CONTENT_WAIVER, WithdrawalConfirmationBoxes } from "./withdrawal-waiver";
import { useOperator } from "@/lib/portal";
import { VatNote } from "@/components/vat-note";
import { WithdrawHere } from "@/components/contracts";

const euros = (cents: number) => (cents / 100).toLocaleString(undefined, { style: "currency", currency: "EUR" });

type T = ReturnType<typeof useI18n>["t"];
/** A size on offer, with its points and price. */
type SizeOffer = CourseOfferView["sizes"][number];
/** The chosen features' extra points and cents. */
type Extra = ReturnType<typeof featuresTotal>;

/** No course can be ordered: only the month's used-up limit is said, otherwise nothing shows. */
function limitElement(t: T, offer: CourseOfferView) {
  return offer.reason === "month_limit" && offer.month ? (
    <p
      className="mt-3 rounded-xl border border-slate-200 p-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300"
      data-testid="course-offer-limit"
    >
      {t("mentor.orders.monthUsed", { limit: offer.month.limit })}
    </p>
  ) : null;
}

/**
 * How the order is paid: `short` when Pro's points don't reach for the size and features, `money` when it is paid
 * with money (bought outright, or Pro without enough points at its discount; the waiver applies like everyone's).
 */
function paymentOf(offer: CourseOfferView, chosen: SizeOffer, extra: Extra) {
  const short = offer.pay === "points" && (offer.balance ?? 0) < chosen.points + extra.points;
  const money = offer.pay === "money" || (short && offer.money);
  return { short, money };
}

/** What the order needs before it may be sent (busy aside). */
type OrderGate = {
  offer: CourseOfferView;
  short: boolean;
  money: ReturnType<typeof paymentOf>["money"];
  waiver: typeof NO_CONTENT_WAIVER;
};

/** The order waits: points too short with no money way, or paying money without both waiver boxes ticked. */
function orderBlocked({ offer, short, money, waiver }: OrderGate) {
  return (short && !offer.money) || (money && !(waiver.waiver && waiver.acknowledged));
}

/** What the order button says: by the organisation, the money price, or the points. */
function orderLabel(
  t: T,
  o: { byOrganisation: boolean; money: OrderGate["money"]; chosen: SizeOffer; extra: Extra },
): string {
  if (o.byOrganisation) return t("mentor.orders.orderOrganisation");
  return o.money
    ? t("mentor.orders.orderMoney", { price: euros(o.chosen.cents + o.extra.cents) })
    : t("mentor.orders.orderPoints", { points: o.chosen.points + o.extra.points });
}

/**
 * A course on request for a confirmed wish (ADR 0148): Pro in course points, or with money at its
 * discount when they don't reach (ADR 0227), the platform's own learners without Pro as a single purchase, members of an organisation at it, within its limit a
 * month (ADR 0166).
 */
export function CourseOffer({ wish }: { wish: LearningWishView }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [offer, setOffer] = useState<CourseOfferView | null>(null);
  const [size, setSize] = useState<OrderSize>("medium");
  // The platform sells it: two separate boxes, the express consent and the acknowledgement (ADR 0285).
  const [waiver, setWaiver] = useState(NO_CONTENT_WAIVER);
  const operator = useOperator();
  const [voucher, setVoucher] = useState("");
  // Features with the course (ADR 0437), paid the same way.
  const [features, setFeatures] = useState<CourseFeatureKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.companionOffer(session.token).then(setOffer, () => setOffer(null));
  }, [session]);

  if (!offer || !session) return null;
  if (offer.pay === "none") return limitElement(t, offer);
  const byOrganisation = offer.pay === "organisation";
  const chosen = offer.sizes.find((s) => s.size === size)!;
  const extra = featuresTotal(offer, size, features);
  const { short, money } = paymentOf(offer, chosen, extra);
  const order = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.orderCourse(session.token, {
        wishId: wish.id,
        size,
        waiver: money && waiver.waiver,
        ...(money ? { pay: "money" as const, waiverAcknowledged: waiver.acknowledged } : {}),
        ...(voucher && money ? { voucher } : {}),
        ...(features.length && !byOrganisation ? { features } : {}),
      });
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.code === "order_open" ? t("mentor.orders.alreadyOpen") : errorText(err),
      );
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <p
        className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300"
        role="status"
      >
        {t("mentor.orders.started")}{" "}
        <Link href="/mentor/memory#orders" className="underline">
          {t("mentor.orders.follow")}
        </Link>
      </p>
    );
  return (
    <div
      className="mt-3 space-y-3 rounded-xl border border-brand-100 bg-brand-50/40 p-4 text-sm dark:border-brand-700 dark:bg-brand-700/10"
      data-testid="course-offer"
    >
      <p className="font-medium">
        {t(wish.status === "no_match" ? "mentor.orders.noneFits" : "mentor.orders.ownCourse")}
      </p>
      <p className="text-slate-600 dark:text-slate-300">{t("mentor.orders.what")}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("mentor.orders.size")}>
        {offer.sizes.map((s) => (
          <button
            key={s.size}
            type="button"
            role="radio"
            aria-checked={size === s.size}
            onClick={() => setSize(s.size)}
            className={`rounded-xl border px-3 py-2 text-left ${size === s.size ? "border-brand-500 bg-white dark:bg-slate-900" : "border-slate-200 dark:border-slate-700"}`}
          >
            <span className="block font-medium">{t(`mentor.orders.sizes.${s.size}`)}</span>
            {!byOrganisation && (
              <span className="block text-xs text-slate-500">
                {offer.pay === "points"
                  ? t("mentor.orders.pointsOrMoney", { points: s.points, price: euros(s.cents) })
                  : euros(s.cents)}
              </span>
            )}
          </button>
        ))}
      </div>
      {!byOrganisation && (
        <FeatureChoices offer={offer} size={size} points={!money} value={features} onChange={setFeatures} />
      )}
      {offer.pay === "points" && (
        <p className="text-xs text-slate-500">{t("mentor.orders.balance", { points: offer.balance ?? 0 })}</p>
      )}
      {short && offer.money && (
        <p className="text-xs text-slate-500">{t("mentor.orders.proMoney", { percent: offer.discountPercent ?? 0 })}</p>
      )}
      {byOrganisation && (
        <p className="text-xs text-slate-500">
          {t("mentor.orders.byOrganisation")}
          {offer.month && ` ${t("mentor.orders.monthLeft", { left: offer.month.left, limit: offer.month.limit })}`}
        </p>
      )}
      {money && (
        <WithdrawalConfirmationBoxes
          seller={operator.company ?? operator.product}
          value={waiver}
          onChange={setWaiver}
        />
      )}
      {money && (
        <VoucherInput value={voucher} onChange={setVoucher} items={[{ item: { kind: "course_request", size } }]} />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy || orderBlocked({ offer, short, money, waiver })}
          onClick={() => void order()}
          data-testid="order-course"
        >
          {orderLabel(t, { byOrganisation, money, chosen, extra })}
        </Button>
      </div>
      {money && <VatNote vat={offer.vat} />}
      <ErrorText error={error} />
    </div>
  );
}

/**
 * My courses on request: what was ordered, where each stands, and the course once it's there. With
 * `bought` (Purchases & invoices) only what was bought from the platform with money, and features bought
 * later for a course (ADR 0437). Each shows its withdrawal button while the server says so.
 */
/** `onCount` tells the page how many there are (Purchases shows them in a tab with that count, and an empty note). */
export function CourseOrders({ bought = false, onCount }: { bought?: boolean; onCount?: (count: number) => void }) {
  const { t, date } = useI18n();
  const { session } = useAuth();
  const [orders, setOrders] = useState<CourseOrderView[]>([]);
  const [later, setLater] = useState<CourseFeatureOrderView[]>([]);
  useEffect(() => {
    if (!session) return;
    api.companionOrders(session.token).then(
      (r) => {
        setOrders(r.orders);
        setLater(r.features ?? []);
      },
      () => {
        setOrders([]);
        setLater([]);
      },
    );
  }, [session]);
  const shown = bought ? orders.filter((o) => o.pay === "money") : orders;
  const laterShown = bought ? later.filter((f) => f.pay === "money") : later;
  const count = shown.length + laterShown.length;
  useEffect(() => onCount?.(count), [count, onCount]);
  if (!count) return onCount ? <p className="text-sm text-slate-500">{t("mentor.orders.noneBought")}</p> : null;
  return (
    <section id={bought ? "course-orders" : "orders"} className="space-y-3" data-testid="course-orders">
      {!onCount && <h2 className="text-lg font-semibold">{t("mentor.orders.title")}</h2>}
      <ul className="space-y-2">
        {shown.map((o) => (
          <li key={o.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">{o.topic ?? t(`mentor.orders.sizes.${o.size}`)}</p>
              <span className="text-xs text-slate-500">
                {o.pay === "organisation" && (o.status === "failed" || o.status === "cancelled")
                  ? t(`mentor.orders.statusOrganisation.${o.status}`)
                  : t(`mentor.orders.status.${o.status}`)}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {t(`mentor.orders.sizes.${o.size}`)} ·{" "}
              {o.pay === "organisation"
                ? t("mentor.orders.organisation")
                : o.pay === "points"
                  ? t("mentor.orders.points", { points: o.points ?? 0 })
                  : euros(o.amountCents ?? 0)}{" "}
              · {date(o.createdAt)}
            </p>
            {/* The course factory's order (ADR 0251): the step it is at. */}
            {o.status === "started" && o.kitJobId && o.step && (
              <p className="text-xs text-slate-500">{t(`commons.org.order.steps.${o.step}`)}</p>
            )}
            {o.features.length > 0 && (
              <p className="text-xs text-slate-500" data-testid="order-features">
                {o.features
                  .map(
                    (f) =>
                      `${t(`mentor.orders.features.names.${f.key}`)} (${t(`commons.owned.features.status.${f.status}`)})`,
                  )
                  .join(" · ")}
              </p>
            )}
            {o.status === "done" && (
              <Link href="/learning" className="mt-1 inline-block text-brand-700 hover:underline dark:text-brand-100">
                {t("mentor.orders.open")}
              </Link>
            )}
            {/* A contract with the platform (ADR 0277); the reference is the order's number, never the wish. */}
            {o.withdrawableUntil && (
              <div className="mt-2">
                <WithdrawHere
                  contract="academy"
                  reference={t("mentor.orders.reference", { id: o.id })}
                  until={o.withdrawableUntil}
                />
              </div>
            )}
          </li>
        ))}
        {laterShown.map((f) => (
          <li
            key={f.id}
            className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800"
            data-testid="feature-order"
          >
            <p className="font-medium">{f.features.map((k) => t(`mentor.orders.features.names.${k}`)).join(", ")}</p>
            <p className="text-xs text-slate-400">
              {f.pay === "points" ? t("mentor.orders.points", { points: f.points ?? 0 }) : euros(f.amountCents ?? 0)} ·{" "}
              {date(f.createdAt)}
            </p>
            {f.withdrawableUntil && (
              <div className="mt-2">
                <WithdrawHere
                  contract="academy"
                  reference={t("mentor.orders.featureReference", { id: f.id })}
                  until={f.withdrawableUntil}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
