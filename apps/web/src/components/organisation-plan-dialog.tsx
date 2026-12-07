"use client";

// Administration → Plan: the dialog that books a plan or changes the running one, with its overview of prices.
import { useEffect, useId, useRef, useState } from "react";
import {
  type OrganisationAddonKey,
  type OrganisationPlanView,
  type PlanOffer,
  type PricingPlanKey,
  type PublicAddon,
} from "@academy/contracts";
import { VoucherInput } from "@/components/platform-voucher";
import { useChangeConsent, PlanChangeAddons } from "@/components/plan/change-addons";
import { askConfirm } from "@/components/dialogs";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n, type I18n, type MessageKey } from "@/lib/i18n";
import {
  addonChoice,
  changeOf,
  nodeUnitOf,
  planPrices,
  priceIn,
  type AddonCounts,
  type Change,
  type Choice,
  type Interval,
  type PaidPlan,
  type Prices,
  type Subscription,
} from "@/components/organisation-plan-prices";

/** What the dialog's parts are drawn with: the words and formats, whether it is busy, and the chosen term. */
interface Look {
  t: I18n["t"];
  date: I18n["date"];
  eur: (cents: number) => string;
  per: (i: Interval) => string;
  busy: boolean;
  interval: Interval;
}

/**
 * When a change of a running plan takes effect, in the words of `keys`: the surcharge now (an upgrade
 * within a paid year), now, or at the end of the paid term.
 */
function timingText(
  keys: readonly [upgrade: MessageKey, now: MessageKey, later: MessageKey],
  { timing, surcharge }: Change,
  sub: Subscription,
  { t, eur, date }: Look,
) {
  return timing === "upgrade_now" && surcharge && sub.periodEnd
    ? t(keys[0], { price: eur(surcharge.cents), days: surcharge.daysLeft, date: date(sub.periodEnd, "long") })
    : timing === "now" || !sub.periodEnd
      ? t(keys[1])
      : t(keys[2], { date: date(sub.periodEnd, "long") });
}

/** One line of the overview: what, its amount and a small note below it. */
const line = (label: string, amount: string, note?: string) => (
  <div className="flex items-baseline justify-between gap-3 text-sm">
    <span>
      {label}
      {note && <span className="block text-xs text-slate-500">{note}</span>}
    </span>
    <span className="shrink-0 tabular-nums">{amount}</span>
  </div>
);

/** A count with − and + (from 0 to `max`), named `label` for screen readers. */
interface Count {
  value: number;
  set: (n: number) => void;
  max: number;
  label: string;
}

/** The − and + buttons around a count. */
const stepper = ({ t, busy }: Look, { value, set, max, label }: Count) => (
  <div className="flex items-center gap-1" role="group" aria-label={label}>
    <Button
      type="button"
      variant="secondary"
      className="px-3"
      disabled={busy || value <= 0}
      onClick={() => set(value - 1)}
      aria-label={t("admin.plan.dialog.less")}
    >
      −
    </Button>
    <span className="w-10 text-center tabular-nums" aria-live="polite">
      {value}
    </span>
    <Button
      type="button"
      variant="secondary"
      className="px-3"
      disabled={busy || value >= max}
      onClick={() => set(value + 1)}
      aria-label={t("admin.plan.dialog.more")}
    >
      +
    </Button>
  </div>
);

/** The monthly/yearly switch for everything in the dialog. */
const intervalSwitch = ({ t, busy, interval }: Look, setTerm: (i: Interval) => void) => (
  <div
    className="inline-flex rounded-full bg-slate-100 p-1 dark:bg-slate-800"
    role="radiogroup"
    aria-label={t("admin.plan.interval")}
    data-testid="plan-interval"
  >
    {(["month", "year"] as const).map((i) => (
      <button
        key={i}
        type="button"
        role="radio"
        aria-checked={interval === i}
        disabled={busy}
        onClick={() => setTerm(i)}
        className={`rounded-full px-4 py-1.5 text-sm font-medium ${interval === i ? "bg-white shadow-sm dark:bg-slate-950" : "text-slate-600 dark:text-slate-300"}`}
      >
        {t(`admin.plan.dialog.interval.${i}`)}
      </button>
    ))}
  </div>
);

/** Which plan is picked and which one runs now, and how to pick another. */
interface OfferPick {
  plan: PaidPlan;
  current: PricingPlanKey | undefined;
  setPlan: (plan: PaidPlan) => void;
}

/** A plan to pick: its price for the term (or that it has only a monthly one), learners, runs and quotas. */
function offerCard(o: PlanOffer, look: Look, { plan, current, setPlan }: OfferPick) {
  const { t, eur, per, busy, interval } = look;
  const price = priceIn(o, interval),
    selected = plan === o.key;
  return (
    <button
      key={o.key}
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={busy || price === null}
      onClick={() => setPlan(o.key as PaidPlan)}
      data-testid={`plan-offer-${o.key}`}
      className={`rounded-xl border p-4 text-left disabled:opacity-50 ${selected ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-slate-800" : "border-slate-200 hover:border-slate-300 dark:border-slate-700"}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{t(`admin.plan.names.${o.key}`)}</span>
        {current === o.key && (
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs dark:bg-slate-700">
            {t("admin.plan.dialog.current")}
          </span>
        )}
      </span>
      {price === null ? (
        <span className="mt-2 block text-sm text-slate-500">{t("admin.plan.dialog.onlyMonthly")}</span>
      ) : (
        <>
          <span className="mt-2 block text-3xl font-semibold tabular-nums">{eur(price)}</span>
          <span className="block text-xs text-slate-500">
            {per(interval)}, {t("admin.plan.dialog.net")}
          </span>
          {interval === "year" && (
            <span className="block text-xs text-slate-500">
              {t("admin.plan.dialog.monthEquivalent", { price: eur(Math.round(price / 12)) })}
            </span>
          )}
        </>
      )}
      <span className="mt-3 block text-xs">{t("admin.plan.dialog.learners", { count: o.learners })}</span>
      {o.quotas.factoryRuns !== undefined && (
        <span className="block text-xs">{t("admin.plan.dialog.runs", { count: o.quotas.factoryRuns })}</span>
      )}
      <span className="block text-xs text-slate-500">
        {t("admin.plan.dialog.quotas", {
          media: o.quotas.mediaGb,
          sources: o.quotas.knowledgeSources,
          live: o.quotas.liveHours,
        })}
      </span>
    </button>
  );
}

/** An add-on to take along with a first booking: what it is, its price, and a count or a tick. */
function addonRow(
  a: PublicAddon,
  look: Look,
  n: number,
  setCount: (key: OrganisationAddonKey, n: number, max: number) => void,
) {
  const { t, eur, per, busy, interval } = look;
  return (
    <li
      key={a.key}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
    >
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-medium">{t(`admin.addons.names.${a.key}`)}</span>
        <span className="block text-xs text-slate-500">{t(`admin.addons.about.${a.key}`)}</span>
        <span className="block text-xs">
          {a.kind === "one_time"
            ? t("admin.plan.dialog.once", { price: eur(a.onceCents ?? 0) })
            : t("admin.plan.dialog.node", { price: eur(nodeUnitOf(a, interval)), interval: per(interval) })}
        </span>
      </span>
      {a.maxQuantity > 1 ? (
        stepper(look, {
          value: n,
          set: (v) => setCount(a.key, v, a.maxQuantity),
          max: a.maxQuantity,
          label: t(`admin.addons.names.${a.key}`),
        })
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={n > 0}
            disabled={busy}
            onChange={(e) => setCount(a.key, e.target.checked ? 1 : 0, 1)}
          />
          {t("admin.plan.dialog.add")}
        </label>
      )}
    </li>
  );
}

/** What the overview shows: the prices, the change, the sentence on its timing, and the voucher. */
interface Summary {
  id: string;
  sub: Subscription | null;
  prices: Prices;
  extras: ReturnType<typeof addonChoice>;
  change: Change;
  voucher: string;
  setVoucher: (v: string) => void;
}

/** The overview: each line, what is due today and what follows each term, and when a change takes effect. */
function summaryElement(look: Look, { id, sub, prices, extras, change, voucher, setVoucher }: Summary) {
  const { t, eur, per, interval } = look;
  const { offer, planCents, packCents, packCount, termCents } = prices;
  const { once, nodes, onceCents, nodeCents } = extras;
  const { ready, same } = change;
  return (
    <section
      className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800"
      aria-labelledby={`${id}-summary`}
      data-testid="plan-summary"
    >
      <h3 id={`${id}-summary`} className="text-sm font-semibold">
        {t("admin.plan.dialog.summary")}
      </h3>
      {offer &&
        planCents !== null &&
        line(
          t("admin.plan.dialog.planLine", { plan: t(`admin.plan.names.${offer.key}`) }),
          eur(planCents),
          per(interval),
        )}
      {packCents &&
        packCount > 0 &&
        line(t("admin.plan.dialog.packCount", { count: packCount }), eur(packCents * packCount), per(interval))}
      {once.map((c) =>
        line(
          `${t(`admin.addons.names.${c.a.key}`)}${c.qty > 1 ? ` × ${c.qty}` : ""}`,
          eur((c.a.onceCents ?? 0) * c.qty),
          t("admin.plan.dialog.onceNote"),
        ),
      )}
      {nodes.map((c) =>
        line(
          `${t(`admin.addons.names.${c.a.key}`)}${c.qty > 1 ? ` × ${c.qty}` : ""}`,
          eur(nodeUnitOf(c.a, interval) * c.qty),
          t("admin.plan.dialog.nodeNote", { interval: per(interval) }),
        ),
      )}
      <div className="space-y-1 border-t border-slate-200 pt-3 dark:border-slate-700">
        {!sub && (
          <div className="flex items-baseline justify-between gap-3 font-semibold">
            <span>{t("admin.plan.dialog.dueToday")}</span>
            <span className="tabular-nums" data-testid="plan-due-today">
              {eur(termCents + onceCents)}
            </span>
          </div>
        )}
        <div className={`flex items-baseline justify-between gap-3 ${sub ? "font-semibold" : "text-sm"}`}>
          <span>{t(sub ? `admin.plan.dialog.newTerm.${interval}` : `admin.plan.dialog.then.${interval}`)}</span>
          <span className="tabular-nums" data-testid="plan-per-term">
            {eur(termCents)}
          </span>
        </div>
        {nodeCents > 0 && (
          <p className="text-xs text-slate-500">
            {t("admin.plan.dialog.nodeLater", { price: eur(nodeCents), interval: per(interval) })}
          </p>
        )}
      </div>
      {sub && ready && (
        <p className="text-xs" data-testid="plan-change-timing">
          {timingText(
            ["admin.plan.dialog.upgradeNow", "admin.plan.dialog.changeNow", "admin.plan.dialog.changeLater"],
            change,
            sub,
            look,
          )}
        </p>
      )}
      {same && <p className="text-xs text-slate-500">{t("admin.plan.dialog.same")}</p>}
      <p className="text-xs text-slate-500">{t("admin.plan.netNote")}</p>
      {!sub && <VoucherInput value={voucher} onChange={setVoucher} />}
    </section>
  );
}

/**
 * Administration → Plan: the dialog that books or changes the plan (ADR 0419). One switch sets
 * monthly or yearly for everything in it: the plans' prices, the packs of learners and the lab
 * nodes. A first booking takes add-ons along; the overview shows what is due today and what
 * follows each term before anything is booked. Prices are net.
 */
export function OrganisationPlanDialog({
  token,
  view,
  error,
  busy,
  run,
  go,
  onView,
  onClose,
}: {
  token: string;
  view: OrganisationPlanView;
  error: string | null;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  go: (load: () => Promise<{ url: string | null }>) => Promise<void>;
  onView: (v: OrganisationPlanView) => void;
  onClose: () => void;
}) {
  const { t, number, date } = useI18n();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const sub = view.subscription;
  const firstOffer = (view.offers.find((o) => o.key === "business") ?? view.offers[0])?.key;
  const [interval, setTerm] = useState<Interval>(sub?.interval ?? "month");
  const [plan, setPlan] = useState<PaidPlan>(
    (sub && sub.plan !== "free" ? sub.plan : (firstOffer ?? "pro")) as PaidPlan,
  );
  const [packs, setPacks] = useState(sub?.extraPacks ?? 0);
  const [addons, setAddons] = useState<AddonCounts>({});
  const [voucher, setVoucher] = useState("");

  // showModal puts it above the page and keeps focus inside, as the site's other questions do.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const eur = (cents: number) => number(cents / 100, { style: "currency", currency: "EUR" });
  const per = (i: Interval) => t(`admin.plan.dialog.per.${i}`);
  const look: Look = { t, date, eur, per, busy, interval };
  const yearly = view.offers.some((o) => o.yearlyCents);
  const choice: Choice = { view, plan, interval, packs, addons };
  const prices = planPrices(choice);
  const extras = addonChoice(choice);
  const { at, rows, consent, setConsent, change, ready, payload } = useChangeConsent(choice, changeOf(choice, prices));
  const { packCents, packCount } = prices;
  const { offered, chosen } = extras;

  const setCount = (key: OrganisationAddonKey, n: number, max: number) =>
    setAddons((c) => ({ ...c, [key]: Math.max(0, Math.min(max, n)) }));
  const book = () => {
    if (!ready) return;
    if (sub) {
      const question = timingText(
        ["admin.plan.upgradeConfirm", "admin.plan.changeConfirm", "admin.plan.changeLaterConfirm"],
        change,
        sub,
        look,
      );
      return void run(async () => {
        if (!(await askConfirm(question))) return;
        onView(
          await api.organisationPlan.change(token, {
            plan,
            interval,
            extraPacks: packCount,
            ...payload,
          }),
        );
        onClose();
      });
    }
    void go(() =>
      api.organisationPlan.checkout(token, {
        plan,
        interval,
        extraPacks: packCount,
        ...(voucher ? { voucher } : {}),
        addons: chosen.map((c) => ({ addon: c.a.key, quantity: c.qty })),
      }),
    );
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      data-testid="plan-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(60rem,calc(100%-2rem))] overflow-y-auto rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {t(sub ? "admin.plan.dialog.changeTitle" : "admin.plan.dialog.title")}
          </h2>
          {yearly && intervalSwitch(look, setTerm)}
        </div>

        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label={t("admin.plan.dialog.plans")}>
          {view.offers.map((o) => offerCard(o, look, { plan, current: sub?.plan, setPlan }))}
        </div>

        <div className="grid gap-5 md:grid-cols-[1fr_20rem]">
          <div className="space-y-5">
            {packCents && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">{t("admin.plan.dialog.packs")}</h3>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <span className="text-sm">
                    {t("admin.plan.dialog.packLine", { price: eur(packCents), interval: per(interval) })}
                  </span>
                  {stepper(look, {
                    value: packs,
                    set: (n) => setPacks(Math.max(0, Math.min(1000, n))),
                    max: 1000,
                    label: t("admin.plan.dialog.packs"),
                  })}
                </div>
                <p className="text-xs text-slate-500">{t("admin.plan.dialog.packsHint")}</p>
              </section>
            )}

            {!sub && offered.length > 0 && (
              <section className="space-y-2" data-testid="plan-dialog-addons">
                <h3 className="text-sm font-semibold">{t("admin.plan.dialog.addons")}</h3>
                <p className="text-xs text-slate-500">{t("admin.plan.dialog.addonsHint")}</p>
                <ul className="space-y-2">{offered.map((a) => addonRow(a, look, addons[a.key] ?? 0, setCount))}</ul>
              </section>
            )}
            {sub && <p className="text-xs text-slate-500">{t("admin.plan.dialog.addonsLater")}</p>}
            {at && <PlanChangeAddons rows={rows} at={at} busy={busy} checked={consent} onChange={setConsent} />}
          </div>

          {summaryElement(look, { id, sub, prices, extras, change, voucher, setVoucher })}
        </div>

        <ErrorText error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="button" disabled={busy || !ready} onClick={book} data-testid="plan-book">
            {t(sub ? "admin.plan.changeButton" : "admin.plan.buy")}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
