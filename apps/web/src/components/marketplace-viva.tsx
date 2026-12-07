"use client";
/** Admin → Sales → Viva: the organisation's account at the platform's Viva.com (ADR 0205). */
import { useEffect, useState } from "react";
import type { VivaAccountView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { sellerBlocked, stateTone } from "@/components/payments/connector-state";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type I18n = ReturnType<typeof useI18n>;

/** The folded view's key value: when Viva was last asked. */
const checkedLine = (s: VivaAccountView["status"], t: I18n["t"], dateTime: I18n["dateTime"]) =>
  s ? t("viva.org.checked", { date: dateTime(s.checkedAt) }) : undefined;

/** Viva's answer for a connected account: verified, payments (agency), the demo id, when it was asked. */
function statusElement(t: I18n["t"], v: VivaAccountView, dateTime: I18n["dateTime"]) {
  const s = v.status;
  const isv = v.kind === "isv";
  return (
    v.connected && (
      <ul className="space-y-0.5 text-sm">
        <li>{t(s?.verified ? "viva.org.verifiedOn" : "viva.org.verifiedOff")}</li>
        {isv && <li>{t(s?.acquiringEnabled ? "viva.org.paymentsOn" : "viva.org.paymentsOff")}</li>}
        {v.demo && v.accountId && <li className="text-xs text-slate-500">{t("viva.org.demo", { id: v.accountId })}</li>}
        {s && <li className="text-xs text-slate-500">{t("viva.org.checked", { date: dateTime(s.checkedAt) })}</li>}
      </ul>
    )
  );
}

/** Whether opening or continuing the account is offered: allowed, the platform set up, the kind right, not ready. */
function canOnboard(v: VivaAccountView): boolean {
  return v.allowed && v.platformReady && !v.kindMismatch && !v.ready;
}

/**
 * Admin → Sales → Viva (ADR 0205): the organisation's account at the platform's Viva.com:
 * a connected account of the marketplace with resale, a merchant of the platform's ISV account
 * with agency. Academy opens it; the organisation completes it on Viva's invitation page.
 */
export function MarketplaceViva({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<VivaAccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Viva's invitation sends the admin back here.
  const [back] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("viva") === "back",
  );
  useEffect(() => {
    api.marketplaceViva(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.connected)) return null;

  const onboard = async () => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign((await api.onboardMarketplaceViva(token)).url);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!(await askConfirm(t("viva.org.disconnectConfirm")))) return;
    setError(null);
    try {
      setV(await api.disconnectMarketplaceViva(token));
    } catch (err) {
      setError(errorText(err));
    }
  };
  const s = v.status;
  const isv = v.kind === "isv";

  return (
    <PanelFrame
      id="viva"
      testId="marketplace-viva"
      title={t("viva.org.title")}
      meta={checkedLine(s, t, dateTime)}
      defaultOpen={back}
      state={
        <Badge tone={stateTone(v.ready, v.connected)}>
          {t(v.connected ? "viva.org.connected" : "viva.org.notConnected")}
        </Badge>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(isv ? "viva.org.aboutAgency" : "viva.org.about")}</p>
      {back && v.connected && (
        <p className="text-sm text-teal-700 dark:text-teal-300" role="status">
          {t("viva.org.back")}
        </p>
      )}
      {!v.platformReady && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("viva.org.platformMissing")}</p>
      )}
      {v.kindMismatch && <p className="text-sm text-amber-700 dark:text-amber-300">{t("viva.org.kindMismatch")}</p>}
      {sellerBlocked(v) && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("viva.org.sellerMissing", {
            fields: v.sellerMissing.map((f) => t(`marketplaceSeller.fields.${f}`)).join(", "),
          })}
        </p>
      )}
      {statusElement(t, v, dateTime)}
      {v.ready && (
        <p className="text-sm text-teal-700 dark:text-teal-300">{t(isv ? "viva.org.readyAgency" : "viva.org.ready")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {canOnboard(v) && (
          <Button disabled={busy || sellerBlocked(v)} onClick={onboard}>
            {t(v.connected ? "viva.org.continue" : "viva.org.start")}
          </Button>
        )}
        {v.connected && (
          <Button variant="ghost" disabled={busy} onClick={disconnect}>
            {t("viva.org.disconnect")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </PanelFrame>
  );
}
