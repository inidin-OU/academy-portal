"use client";
/** Admin → Sales → Mollie: the organisation's Mollie account, the platform's or its own (ADR 0205, 0268). */
import { useEffect, useState } from "react";
import type { MollieAccountView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const BACK = ["done", "cancelled", "error", "taken", "inUse"] as const;

type I18n = ReturnType<typeof useI18n>;

/** The folded view's key value: when Mollie was last asked. */
const checkedLine = (s: MollieAccountView["status"], t: I18n["t"], dateTime: I18n["dateTime"]) =>
  s ? t("mollie.org.checked", { date: dateTime(s.checkedAt) }) : undefined;

/** The intro by how the organisation uses Mollie: its own account, or the platform's with agency or resale. */
function aboutKey(v: MollieAccountView) {
  if (v.use === "own") return "mollie.org.aboutOwn";
  return v.saleModel === "agency" ? "mollie.org.aboutAgency" : "mollie.org.about";
}

/** Whether the line about the return from Mollie shows: always, except "done" without an organisation yet. */
function showsBack(back: (typeof BACK)[number], v: MollieAccountView) {
  return back !== "done" || v.organizationId;
}

/** Connected with its own Mollie account (ADR 0268): then the own-account options show. */
function ownConnected(v: MollieAccountView) {
  return v.use === "own" && v.organizationId;
}

/** Mollie's answer: the onboarding state, payments, settlements, when it was asked. */
function statusElement(t: I18n["t"], s: MollieAccountView["status"], dateTime: I18n["dateTime"]) {
  return (
    s && (
      <ul className="space-y-0.5 text-sm">
        <li>
          {t(
            `mollie.org.onboarding.${s.onboarding === "completed" || s.onboarding === "in-review" ? s.onboarding : "needs-data"}`,
          )}
        </li>
        <li>{t(s.payments ? "mollie.org.paymentsOn" : "mollie.org.paymentsOff")}</li>
        <li>{t(s.settlements ? "mollie.org.settlementsOn" : "mollie.org.settlementsOff")}</li>
        <li className="text-xs text-slate-500">{t("mollie.org.checked", { date: dateTime(s.checkedAt) })}</li>
      </ul>
    )
  );
}

/**
 * Admin → Sales → Mollie (ADR 0205): the organisation connects its own Mollie account through
 * Mollie's consent screen. With agency buyers pay into it; with resale the platform routes the
 * share to it. Outside the marketplace it sells with it on its own account (ADR 0268). Shown where
 * the platform sells or pays through Mollie, or lets the organisation sell with it.
 */
export function MarketplaceMollie({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<MollieAccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mollie's consent screen sends the admin back with how it went.
  const [back] = useState(() => {
    if (typeof window === "undefined") return null;
    const r = new URLSearchParams(window.location.search).get("mollie");
    return (BACK as readonly string[]).includes(r ?? "") ? (r as (typeof BACK)[number]) : null;
  });
  useEffect(() => {
    api.marketplaceMollie(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.organizationId)) return null;

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign((await api.connectMarketplaceMollie(token)).url);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!(await askConfirm(t("mollie.org.disconnectConfirm")))) return;
    setError(null);
    try {
      setV(await api.disconnectMarketplaceMollie(token));
    } catch (err) {
      setError(errorText(err));
    }
  };
  /** Klarna on its own Mollie account (ADR 0268): the organisation turned it on at Mollie and says so. */
  const klarna = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setV(await api.saveMollieOwnOptions(token, { klarna: on }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const s = v.status;

  return (
    <PanelFrame
      id="mollie"
      testId="marketplace-mollie"
      title={t("mollie.org.title")}
      meta={checkedLine(s, t, dateTime)}
      defaultOpen={!!back}
      state={
        <Badge tone={v.organizationId ? "green" : "slate"}>
          {t(v.organizationId ? "mollie.org.connected" : "mollie.org.notConnected")}
        </Badge>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(aboutKey(v))}</p>
      {back && showsBack(back, v) && (
        <p
          className={`text-sm ${back === "done" ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300"}`}
          role="status"
        >
          {t(`mollie.org.back.${back}`)}
        </p>
      )}
      {!v.platformReady && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("mollie.org.platformMissing")}</p>
      )}
      {statusElement(t, s, dateTime)}
      {ownConnected(v) && !v.subscriptions && (
        <p className="text-sm text-amber-700 dark:text-amber-300" data-testid="mollie-subscriptions-hint">
          {t("mollie.org.subscriptionsHint")}
        </p>
      )}
      {ownConnected(v) && (
        <label className="flex items-start gap-2 text-sm" data-testid="mollie-own-klarna">
          <input
            type="checkbox"
            className="mt-1"
            checked={!!v.ownKlarna}
            disabled={busy}
            onChange={(e) => void klarna(e.target.checked)}
          />
          <span>
            {t("mollie.org.klarna")}
            <span className="block text-xs text-slate-500">{t("mollie.org.klarnaHint")}</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {v.allowed && v.platformReady && (
          <Button disabled={busy} onClick={connect}>
            {t(v.organizationId ? "mollie.org.reconnect" : "mollie.org.connect")}
          </Button>
        )}
        {v.organizationId && (
          <Button variant="ghost" disabled={busy} onClick={disconnect}>
            {t("mollie.org.disconnect")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </PanelFrame>
  );
}
