"use client";
// Course features (ADR 0437): choosing them when ordering a course, and adding more to a course one owns.
import { useEffect, useState } from "react";
import type { CourseFeatureKey, CourseFeaturesView, CourseOfferView, OrderSize } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "./ui";
import { VatNote } from "./vat-note";
import { NO_CONTENT_WAIVER, WithdrawalConfirmationBoxes } from "./withdrawal-waiver";
import {
  balanceElement,
  euros,
  featureElement,
  noPayElement,
  orderElement,
  payMoneyElement,
  payState,
} from "./course-features-parts";

/**
 * The features that can come with a course on request (ADR 0437), as boxes to tick in the order
 * dialog: each with what it costs for the chosen size, in points or money as the course is paid.
 */
export function FeatureChoices({
  offer,
  size,
  points,
  value,
  onChange,
}: {
  offer: CourseOfferView;
  size: OrderSize;
  /** Paid in points (else money). */
  points: boolean;
  value: CourseFeatureKey[];
  onChange: (next: CourseFeatureKey[]) => void;
}) {
  const { t } = useI18n();
  if (!offer.features.length) return null;
  return (
    <fieldset className="space-y-1" data-testid="feature-choices">
      <legend className="font-medium">{t("mentor.orders.features.title")}</legend>
      <p className="text-xs text-slate-500">{t("mentor.orders.features.hint")}</p>
      {offer.features.map((f) => {
        const price = f.sizes.find((s) => s.size === size)!;
        const on = value.includes(f.key);
        return (
          <label key={f.key} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={on}
              onChange={() => onChange(on ? value.filter((k) => k !== f.key) : [...value, f.key])}
              data-testid={`feature-${f.key}`}
            />
            <span>
              <span className="block">{t(`mentor.orders.features.names.${f.key}`)}</span>
              <span className="block text-xs text-slate-500">
                {t(`mentor.orders.features.about.${f.key}`)} ·{" "}
                {points ? t("mentor.orders.points", { points: price.points }) : euros(price.cents)}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** What the chosen features add to a course order, for its button. */
export function featuresTotal(
  offer: CourseOfferView,
  size: OrderSize,
  chosen: CourseFeatureKey[],
): { points: number; cents: number } {
  return chosen.reduce(
    (sum, key) => {
      const price = offer.features.find((f) => f.key === key)?.sizes.find((s) => s.size === size);
      return price ? { points: sum.points + price.points, cents: sum.cents + price.cents } : sum;
    },
    { points: 0, cents: 0 },
  );
}

/**
 * A course the person owns, and its features (ADR 0437): what they have (and where each stands), and
 * adding more with points or money. The transcript of what is spoken comes with each and costs nothing.
 * An organisation's course has none here: organisations have no points and set their own prices.
 */
export function CourseFeatures({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const operator = useOperator();
  const [view, setView] = useState<CourseFeaturesView | null>(null);
  const [chosen, setChosen] = useState<CourseFeatureKey[]>([]);
  const [payMoney, setPayMoney] = useState(false);
  const [waiver, setWaiver] = useState(NO_CONTENT_WAIVER);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!session) return;
    api.courseFeatures(session.token, courseId).then(setView, () => setView(null));
  };
  useEffect(load, [session, courseId]);

  if (!session || !view) return null;
  const { total, short, money } = payState(view, chosen, payMoney);

  const order = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.orderCourseFeatures(session.token, courseId, {
        features: chosen,
        ...(money
          ? { pay: "money" as const, waiver: waiver.waiver, waiverAcknowledged: waiver.acknowledged }
          : { pay: "points" as const }),
      });
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else {
        setChosen([]);
        setDone(t("commons.owned.features.ordered"));
        load();
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  /** Ticks or unticks a feature to add. */
  const toggle = (key: CourseFeatureKey) =>
    setChosen((c) => (c.includes(key) ? c.filter((k) => k !== key) : [...c, key]));

  const redeem = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.redeemPointsVoucher(session.token, code.trim());
      setCode("");
      setDone(t("commons.owned.features.voucherDone", { points: r.points }));
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-sm" data-testid="course-features">
      <ul className="space-y-1">
        {view.features.map((f) => (
          <li key={f.key} className="flex flex-wrap items-center gap-2">
            {featureElement(t, { f, view, chosen, payMoney, toggle })}
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">{t("commons.owned.features.transcript")}</p>
      {view.pay === "none" && noPayElement(t)}
      {view.pay === "points" && balanceElement(t, view)}
      {view.pay === "points" && view.money && payMoneyElement(t, view, { payMoney, setPayMoney })}
      {chosen.length > 0 && money && (
        <WithdrawalConfirmationBoxes
          seller={operator.company ?? operator.product}
          value={waiver}
          onChange={setWaiver}
        />
      )}
      {chosen.length > 0 &&
        view.pay !== "none" &&
        orderElement(t, { view, total, short, money, waiver, busy, order: () => void order() })}
      {chosen.length > 0 && money && <VatNote vat={view.vat} />}
      {/* A free voucher brings the first points: offered whatever the balance. */}
      <div className="flex flex-wrap items-center gap-2" data-testid="points-voucher">
        <input
          className="w-44 rounded-lg border border-slate-300 px-2 py-1 text-xs uppercase dark:border-slate-700 dark:bg-slate-900"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("commons.owned.features.voucherPlaceholder")}
          aria-label={t("commons.owned.features.voucher")}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || code.trim().length < 4}
          onClick={() => void redeem()}
        >
          {t("commons.owned.features.voucher")}
        </Button>
      </div>
      {done && (
        <p className="text-xs text-emerald-700 dark:text-emerald-300" role="status">
          {done}
        </p>
      )}
      <ErrorText error={error} />
    </div>
  );
}
