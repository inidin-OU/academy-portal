"use client";
/** Admin → Sales → Adyen: the organisation's account holder at the platform's Adyen (ADR 0205). */
import { useEffect, useState } from "react";
import type { AdyenAccountView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { sellerBlocked, stateTone } from "@/components/payments/connector-state";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type I18n = ReturnType<typeof useI18n>;

/** The folded view's key value: when Adyen was last asked. */
const checkedLine = (s: AdyenAccountView["status"], t: I18n["t"], dateTime: I18n["dateTime"]) =>
  s ? t("adyen.org.checked", { date: dateTime(s.checkedAt) }) : undefined;

/** Adyen's answer: payments, payouts (with the verification while they are off), problems, when it was asked. */
function statusElement(t: I18n["t"], s: AdyenAccountView["status"], dateTime: I18n["dateTime"]) {
  return (
    s && (
      <ul className="space-y-0.5 text-sm">
        <li>{t(s.payments ? "adyen.org.paymentsOn" : "adyen.org.paymentsOff")}</li>
        <li>
          {t(s.payouts ? "adyen.org.payoutsOn" : "adyen.org.payoutsOff")}
          {!s.payouts && s.verification ? ` · ${t("adyen.org.verification", { status: s.verification })}` : ""}
        </li>
        {s.problems.length > 0 && (
          <li className="text-amber-700 dark:text-amber-300">
            {t("adyen.org.problems", { problems: s.problems.join("; ") })}
          </li>
        )}
        <li className="text-xs text-slate-500">{t("adyen.org.checked", { date: dateTime(s.checkedAt) })}</li>
      </ul>
    )
  );
}

/**
 * Admin → Sales → Adyen (ADR 0205): the organisation's account holder at the platform's
 * Adyen. Academy opens it from the seller data; the organisation completes and verifies it on
 * Adyen's hosted onboarding. Shown where the platform sells or pays through Adyen.
 */
export function MarketplaceAdyen({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<AdyenAccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Adyen's onboarding sends the admin back here.
  const [back] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("adyen") === "back",
  );
  useEffect(() => {
    api.marketplaceAdyen(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.connected)) return null;

  const onboard = async () => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign((await api.onboardMarketplaceAdyen(token)).url);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!(await askConfirm(t("adyen.org.disconnectConfirm")))) return;
    setError(null);
    try {
      setV(await api.disconnectMarketplaceAdyen(token));
    } catch (err) {
      setError(errorText(err));
    }
  };
  const s = v.status;
  const ready = !!s?.payments && !!s.payouts;

  return (
    <PanelFrame
      id="adyen"
      testId="marketplace-adyen"
      title={t("adyen.org.title")}
      meta={checkedLine(s, t, dateTime)}
      defaultOpen={back}
      state={
        <Badge tone={stateTone(ready, v.connected)}>
          {t(v.connected ? "adyen.org.connected" : "adyen.org.notConnected")}
        </Badge>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(v.saleModel === "agency" ? "adyen.org.aboutAgency" : "adyen.org.about")}
      </p>
      {back && v.connected && (
        <p className="text-sm text-teal-700 dark:text-teal-300" role="status">
          {t("adyen.org.back")}
        </p>
      )}
      {!v.platformReady && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("adyen.org.platformMissing")}</p>
      )}
      {sellerBlocked(v) && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("adyen.org.sellerMissing", {
            fields: v.sellerMissing.map((f) => t(`marketplaceSeller.fields.${f}`)).join(", "),
          })}
        </p>
      )}
      {statusElement(t, s, dateTime)}
      {ready && <p className="text-sm text-teal-700 dark:text-teal-300">{t("adyen.org.ready")}</p>}
      <div className="flex flex-wrap gap-2">
        {v.allowed && v.platformReady && (
          <Button disabled={busy || sellerBlocked(v)} onClick={onboard}>
            {t(v.connected ? "adyen.org.continue" : "adyen.org.start")}
          </Button>
        )}
        {v.connected && (
          <Button variant="ghost" disabled={busy} onClick={disconnect}>
            {t("adyen.org.disconnect")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </PanelFrame>
  );
}
