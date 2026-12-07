"use client";
/** Admin → Sales → payouts through Stripe: the organisation's connected account at Stripe (ADR 0205). */
import { useEffect, useState } from "react";
import type { ConnectedAccountView, MarketplaceProvider } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Select } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type I18n = ReturnType<typeof useI18n>;

/** The folded view's key value: when Stripe was last asked. */
const checkedLine = (s: ConnectedAccountView["status"], t: I18n["t"], dateTime: I18n["dateTime"]) =>
  s ? t("marketplaceStripe.checked", { date: dateTime(s.checkedAt) }) : undefined;

function StripeState({ v, ready }: { v: ConnectedAccountView; ready: boolean }) {
  const { t } = useI18n();
  if (!v.accountId) return null;
  return (
    <Badge tone={ready ? "green" : "amber"}>
      {t(ready ? "marketplaceStripe.ready" : "marketplaceStripe.notReady")}
    </Badge>
  );
}

/** Stripe's answer: charges, transfers, payouts, requirements due, when it was asked. */
function statusElement(t: I18n["t"], s: ConnectedAccountView["status"], dateTime: I18n["dateTime"]) {
  return (
    s && (
      <ul className="space-y-0.5 text-sm">
        <li>{t(s.charges ? "marketplaceStripe.chargesOn" : "marketplaceStripe.chargesOff")}</li>
        <li>{t(s.transfers ? "marketplaceStripe.transfersOn" : "marketplaceStripe.transfersOff")}</li>
        <li>{t(s.payouts ? "marketplaceStripe.payoutsOn" : "marketplaceStripe.payoutsOff")}</li>
        {s.due > 0 && (
          <li className="text-amber-700 dark:text-amber-300">{t("marketplaceStripe.due", { count: String(s.due) })}</li>
        )}
        <li className="text-xs text-slate-500">{t("marketplaceStripe.checked", { date: dateTime(s.checkedAt) })}</li>
      </ul>
    )
  );
}

/** The connect button's label: connect, update (ready) or continue the onboarding. */
function connectKey(v: ConnectedAccountView, ready: boolean) {
  if (!v.accountId) return "marketplaceStripe.connect";
  return ready ? "marketplaceStripe.update" : "marketplaceStripe.continue";
}

/**
 * Admin → Sales → Auszahlungen über Stripe (ADR 0205): the organisation connects its own
 * account at Stripe through Stripe's onboarding; payout runs then pay it by transfer. Shown where
 * the platform pays through Stripe.
 */
export function MarketplaceStripe({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<ConnectedAccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.marketplaceStripe(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.accountId)) return null;

  const open = async (f: () => Promise<{ url: string }>) => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign((await f()).url);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const choose = async (provider: MarketplaceProvider | null) => {
    setError(null);
    try {
      setV(await api.saveMarketplacePayoutProvider(token, provider));
    } catch (err) {
      setError(errorText(err));
    }
  };
  const s = v.status;
  const ready = !!s?.transfers;

  return (
    <PanelFrame
      id="stripe"
      testId="marketplace-stripe"
      title={t("marketplaceStripe.title")}
      meta={checkedLine(s, t, dateTime)}
      state={<StripeState v={v} ready={ready} />}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(v.saleModel === "agency" ? "marketplaceStripe.aboutAgency" : "marketplaceStripe.about")}
      </p>
      {!v.platformReady && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("marketplaceStripe.platformMissing")}</p>
      )}
      {statusElement(t, s, dateTime)}
      <div className="flex flex-wrap gap-2">
        {v.allowed && v.platformReady && (
          <Button disabled={busy} onClick={() => open(() => api.connectMarketplaceStripe(token))}>
            {t(connectKey(v, ready))}
          </Button>
        )}
        {v.accountId && s?.dashboard === "express" && (
          <Button variant="secondary" disabled={busy} onClick={() => open(() => api.marketplaceStripeDashboard(token))}>
            {t("marketplaceStripe.dashboard")}
          </Button>
        )}
      </div>
      {v.providers.length > 1 && (
        <Field label={t("marketplaceStripe.provider")} hint={t("marketplaceStripe.providerHint")}>
          <Select
            value={v.payoutProvider ?? ""}
            onChange={(e) => choose((e.target.value || null) as MarketplaceProvider | null)}
          >
            <option value="">{t("marketplaceStripe.providerAuto")}</option>
            {v.providers.map((p) => (
              <option key={p} value={p}>
                {t(`marketplaceStripe.providerNames.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <ErrorText error={error} />
    </PanelFrame>
  );
}
