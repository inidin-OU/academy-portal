"use client";
/** Pro (Premium) for the platform's own learners: the plan, buying with a trial, the subscription (ADR 0089). */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { PremiumInterval, PremiumView } from "@academy/contracts";
import { Button, buttonClass, Card, ErrorText } from "@/components/ui";
import { WithdrawHere } from "@/components/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useLegalDocuments, withdrawalHref } from "@/lib/legal";
import { useErrorText } from "@/lib/use-error-text";
import { RedeemVoucher, VoucherInput, VoucherLine } from "@/components/platform-voucher";
import { RichText } from "@/lib/i18n/rich-text";
import { VatNote } from "@/components/vat-note";
import { WhatProIncludes } from "@/components/premium/what-pro-includes";

type I18n = ReturnType<typeof useI18n>;

/** Whether buying starts with the trial: offered once, with days. */
function hasTrial(view: PremiumView): boolean {
  return view.trialAvailable && view.trialDays > 0;
}

/** The current plan's status line: trial until, renews or the year's follow-up price, past due, ends on, ended. */
function subStatusElement(
  t: I18n["t"],
  sub: NonNullable<PremiumView["subscription"]>,
  date: I18n["date"],
  money: (cents: number, currency: string) => string,
) {
  return (
    <p className="text-sm">
      {sub.status === "trialing" &&
        sub.trialEnd &&
        !sub.cancelAtPeriodEnd &&
        t("premium.trialUntil", { date: date(sub.trialEnd, "long") })}
      {sub.status === "active" &&
        sub.periodEnd &&
        !sub.cancelAtPeriodEnd &&
        (sub.thenMonthCents
          ? t("premium.yearThen", {
              date: date(sub.periodEnd, "long"),
              price: money(sub.thenMonthCents, sub.currency),
            })
          : t("premium.renews", { date: date(sub.periodEnd, "long") }))}
      {sub.status === "past_due" && t("premium.pastDue")}
      {sub.cancelAtPeriodEnd && sub.periodEnd && t("premium.endsOn", { date: date(sub.periodEnd, "long") })}
      {(sub.status === "ended" || sub.status === "expired") && t("premium.ended")}
    </p>
  );
}

/**
 * Premium for the platform's own learners (ADR 0089): what it unlocks, monthly or yearly with a
 * trial once, paid on Stripe's page; cancelling ends it at the end of the paid period.
 */
export function PremiumPanel({ token }: { token: string }) {
  const { t, number, date } = useI18n();
  const withdrawalAt = withdrawalHref(useLegalDocuments());
  const errorText = useErrorText();
  const [view, setView] = useState<PremiumView | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [interval, setChoice] = useState<PremiumInterval>("month"),
    [accepted, setAccepted] = useState(false),
    [voucher, setVoucher] = useState("");
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  useEffect(() => {
    // Back from Stripe: read the purchase back at once instead of waiting for the webhook.
    const back = new URLSearchParams(window.location.search).has("checkout");
    void run(async () => setView(back ? await api.premium.sync(token) : await api.premium.get(token)));
    if (back) window.history.replaceState(null, "", "/premium");
  }, [token, run]);
  if (!view)
    return (
      <>
        <ErrorText error={error} />
        {!error && <p>{t("common.loading")}</p>}
      </>
    );
  const money = (cents: number, currency: string) =>
    number(cents / 100, { style: "currency", currency: currency.toUpperCase() });
  const sub = view.subscription;
  const price = view.prices.find((p) => p.interval === interval) ?? view.prices[0]!;
  const go = (load: () => Promise<{ url: string | null }>) =>
    run(async () => {
      const { url } = await load();
      if (url) window.location.assign(url);
    });
  return (
    <div className="max-w-3xl space-y-4">
      <WhatProIncludes view={view} />
      <ErrorText error={error} />
      {!view.eligible ? (
        <Card>
          <p className="text-sm">{t("premium.notEligible")}</p>
        </Card>
      ) : view.source === "manual" ? (
        <Card>
          <p className="text-sm">
            {view.until ? t("premium.manualUntil", { date: date(view.until) }) : t("premium.manual")}
          </p>
        </Card>
      ) : sub ? (
        <Card className="space-y-3">
          <h2 className="font-semibold">
            {t("premium.yourPlan", {
              price: money(sub.amountCents, sub.currency),
              interval: t(`premium.per.${sub.interval}`),
            })}
          </h2>
          {subStatusElement(t, sub, date, money)}
          <div className="flex flex-wrap gap-2">
            {sub.cancelAtPeriodEnd ? (
              <Button disabled={busy} onClick={() => void run(async () => setView(await api.premium.resume(token)))}>
                {t("premium.resume")}
              </Button>
            ) : (
              // § 312k BGB: cancelling goes through the cancellation page with its confirmation step.
              ["trialing", "active", "past_due"].includes(sub.status) && (
                <Link className={buttonClass("secondary")} href="/cancel">
                  {t("common.cancelContracts")}
                </Link>
              )
            )}
            {/* The withdrawal button right next to it, as visible (Art. 11a CRD), while the server says Pro may be withdrawn from. */}
            <WithdrawHere contract="premium" until={sub.withdrawableUntil} />
            <Button variant="ghost" disabled={busy} onClick={() => void go(() => api.premium.portal(token))}>
              {t("premium.portal")}
            </Button>
          </div>
          {sub.voucher ? (
            <VoucherLine voucher={sub.voucher} />
          ) : (
            ["trialing", "active", "past_due"].includes(sub.status) &&
            !sub.cancelAtPeriodEnd && (
              <RedeemVoucher
                busy={busy}
                onRedeem={(code) => void run(async () => setView(await api.premium.voucher(token, code)))}
              />
            )
          )}
          <p className="text-xs text-slate-500">{t("premium.cancelRule")}</p>
        </Card>
      ) : !view.available || !view.features.length ? (
        view.features.length ? (
          <Card>
            <p className="text-sm">{t("premium.unavailable")}</p>
          </Card>
        ) : null
      ) : (
        <Card className="space-y-4">
          <h2 className="font-semibold">{t("premium.choose")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {view.prices.map((p) => (
              <label
                key={p.interval}
                className={`cursor-pointer rounded-xl border p-4 ${interval === p.interval ? "border-brand-500 bg-brand-50 dark:bg-slate-800" : "border-slate-200 dark:border-slate-700"}`}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="interval"
                  checked={interval === p.interval}
                  onChange={() => setChoice(p.interval)}
                />
                <span className="block text-sm font-medium">{t(`premium.plans.${p.interval}`)}</span>
                <span className="block text-2xl font-semibold">{money(p.amountCents, p.currency)}</span>
                <span className="block text-xs text-slate-500">{t(`premium.per.${p.interval}`)}</span>
                {p.interval === "year" && (
                  <span className="mt-1 block text-xs text-slate-500">
                    {t("premium.yearNote", { price: money(view.prices[0]!.amountCents, view.prices[0]!.currency) })}
                  </span>
                )}
              </label>
            ))}
          </div>
          <VatNote vat={view.vat} />
          <p className="text-sm">
            {hasTrial(view)
              ? t("premium.trial", {
                  days: view.trialDays,
                  price: money(price.amountCents, price.currency),
                  interval: t(`premium.per.${price.interval}`),
                })
              : t("premium.noTrial")}
          </p>
          <p className="text-xs text-slate-500">{t("premium.cancelRule")}</p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              <RichText
                text={t("premium.accept")}
                tags={{
                  terms: (s) => (
                    <a
                      className="text-brand-600 underline"
                      href={view.termsUrl ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {s}
                    </a>
                  ),
                }}
              />
            </span>
          </label>
          <VoucherInput
            value={voucher}
            onChange={setVoucher}
            items={[{ item: { kind: "premium", interval: price.interval } }]}
          />
          <Button
            disabled={busy || !accepted}
            onClick={() =>
              void go(() =>
                api.premium.checkout(token, {
                  interval: price.interval,
                  acceptTerms: true,
                  ...(voucher ? { voucher } : {}),
                }),
              )
            }
          >
            {hasTrial(view) ? t("premium.startTrial") : t("premium.buy")}
          </Button>
          <p className="text-xs text-slate-500">
            {t("premium.stripe")}{" "}
            {withdrawalAt && (
              <a className="underline" href={withdrawalAt} target="_blank" rel="noopener">
                {t("common.withdrawalInfo")}
              </a>
            )}
          </p>
        </Card>
      )}
    </div>
  );
}
