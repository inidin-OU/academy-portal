// Pieces of the course features view (ADR 0437): what the person pays, each feature's row, the payment notes
// and the order button. Plain functions and render functions, no hooks.
import type { CourseFeatureKey, CourseFeaturesView } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { Badge, Button } from "./ui";
import type { NO_CONTENT_WAIVER } from "./withdrawal-waiver";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** One feature of the course, as the view lists it. */
type Feature = CourseFeaturesView["features"][number];
/** Points and cents added up. */
type Total = { points: number; cents: number };

/** Cents as euros in the browser's number format. */
export const euros = (cents: number) => (cents / 100).toLocaleString(undefined, { style: "currency", currency: "EUR" });

/**
 * What an order of the chosen features costs and how it is paid: the total of the open ones chosen,
 * whether the points are short, and whether it is paid with money.
 */
export function payState(view: CourseFeaturesView, chosen: CourseFeatureKey[], payMoney: boolean) {
  const open = view.features.filter((f) => !f.status || f.status === "failed" || f.status === "returned");
  const total = open
    .filter((f) => chosen.includes(f.key))
    .reduce((s, f) => ({ points: s.points + f.points, cents: s.cents + f.cents }), { points: 0, cents: 0 });
  const short = view.pay === "points" && (view.balance ?? 0) < total.points;
  const money = view.pay === "money" || payMoney || (short && view.money);
  return { open, total, short, money };
}

/** What a feature's row needs. */
export interface FeatureOf {
  f: Feature;
  view: CourseFeaturesView;
  chosen: CourseFeatureKey[];
  payMoney: boolean;
  toggle: (key: CourseFeatureKey) => void;
}

/** A feature's row: where it stands when ordered, else its price (and a box to tick when it can be paid). */
export function featureElement(t: T, { f, view, chosen, payMoney, toggle }: FeatureOf) {
  return f.status && f.status !== "failed" && f.status !== "returned" ? (
    <>
      <span>{t(`mentor.orders.features.names.${f.key}`)}</span>
      <Badge tone={f.status === "ready" ? "green" : "amber"}>{t(`commons.owned.features.status.${f.status}`)}</Badge>
    </>
  ) : view.pay === "none" ? (
    <span className="text-slate-500">
      {t(`mentor.orders.features.names.${f.key}`)} · {t("mentor.orders.points", { points: f.points })}
    </span>
  ) : (
    <label className="flex items-start gap-2">
      <input
        type="checkbox"
        className="mt-1"
        checked={chosen.includes(f.key)}
        onChange={() => toggle(f.key)}
        data-testid={`add-feature-${f.key}`}
      />
      <span>
        <span className="block">{t(`mentor.orders.features.names.${f.key}`)}</span>
        <span className="block text-xs text-slate-500">
          {t(`mentor.orders.features.about.${f.key}`)} ·{" "}
          {view.pay === "points" && !payMoney ? t("mentor.orders.points", { points: f.points }) : euros(f.cents)}
        </span>
        {f.status === "failed" && (
          <span className="block text-xs text-amber-700 dark:text-amber-300">{t("commons.owned.features.failed")}</span>
        )}
      </span>
    </label>
  );
}

/** The note that this course cannot get features added here. */
export function noPayElement(t: T) {
  return (
    <p className="text-xs text-slate-500" data-testid="features-no-pay">
      {t("commons.owned.features.none")}
    </p>
  );
}

/** The person's points balance. */
export function balanceElement(t: T, view: CourseFeaturesView) {
  return <p className="text-xs text-slate-500">{t("mentor.orders.balance", { points: view.balance ?? 0 })}</p>;
}

/** The box to pay with money instead of points (with the Pro discount, if any). */
export function payMoneyElement(
  t: T,
  view: CourseFeaturesView,
  { payMoney, setPayMoney }: { payMoney: boolean; setPayMoney: (on: boolean) => void },
) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={payMoney} onChange={(e) => setPayMoney(e.target.checked)} />
      {view.discountPercent !== null
        ? t("commons.owned.features.payMoneyPro", { percent: view.discountPercent })
        : t("commons.owned.features.payMoney")}
    </label>
  );
}

/** What the order button needs. */
export interface OrderOf {
  view: CourseFeaturesView;
  total: Total;
  short: boolean;
  money: boolean;
  waiver: typeof NO_CONTENT_WAIVER;
  busy: boolean;
  order: () => void;
}

/** The order button with its price, closed while points are short or the waiver is not given. */
export function orderElement(t: T, { view, total, short, money, waiver, busy, order }: OrderOf) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        disabled={busy || (short && !view.money) || (money && !(waiver.waiver && waiver.acknowledged))}
        onClick={order}
        data-testid="order-features"
      >
        {money
          ? t("commons.owned.features.orderMoney", { price: euros(total.cents) })
          : t("commons.owned.features.orderPoints", { points: total.points })}
      </Button>
      {short && !view.money && <span className="text-xs text-slate-500">{t("commons.owned.features.short")}</span>}
    </div>
  );
}
