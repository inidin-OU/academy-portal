"use client";
/** Admin → Sales → Payments: the organisation's own Viva.com merchant account and its webhook (ADR 0271). */
import { useEffect, useState } from "react";
import type { OwnVivaView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { OwnVivaDialog } from "@/components/payments/own-viva-dialog";
import { askConfirm } from "@/components/dialogs";
import { Copyable } from "@/components/payment-settings";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Explain } from "@/components/steps";

type I18n = ReturnType<typeof useI18n>;

/** The state badge: ready (green), connected but not ready (amber), or not connected. */
function badgeElement(t: I18n["t"], v: OwnVivaView) {
  return (
    <Badge tone={v.ready ? "green" : v.connected ? "amber" : "slate"}>
      {t(v.ready ? "viva.own.ready" : v.connected ? "viva.own.notReady" : "viva.own.notConnected")}
    </Badge>
  );
}

/** The connected account's details: merchant, key, when it was checked. */
function accountElement(t: I18n["t"], v: OwnVivaView, dateTime: I18n["dateTime"]) {
  return (
    v.connected && (
      <ul className="space-y-0.5 text-sm">
        <li>{t("viva.own.merchant", { id: v.merchantId ?? "" })}</li>
        <li>{t("viva.own.client", { id: v.clientId ?? "", hint: v.keyHint ?? "" })}</li>
        <li>{t(v.sourceReady ? "viva.own.sourceOn" : "viva.own.sourceOff")}</li>
        {v.checkedAt && (
          <li className="text-xs text-slate-500">{t("viva.own.checked", { date: dateTime(v.checkedAt) })}</li>
        )}
      </ul>
    )
  );
}

/** The webhook box: the address to create in the provider's dashboard, whether a webhook came, and asking again. */
function webhookElement(
  t: I18n["t"],
  v: OwnVivaView,
  dateTime: I18n["dateTime"],
  busy: boolean,
  refresh: () => Promise<boolean>,
) {
  return (
    v.connected && (
      <div
        className="space-y-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700"
        data-testid="own-viva-webhook"
      >
        <p className="font-medium">{t("viva.own.webhookTitle")}</p>
        <Explain text={t("viva.own.webhookHow", { events: v.webhookEvents.join(", ") })} />
        <Copyable value={v.webhookUrl} label={t("viva.own.webhookUrl")} />
        <p
          className={v.webhookCheckedAt ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300"}
          role="status"
        >
          {v.webhookCheckedAt
            ? t("viva.own.webhookChecked", { date: dateTime(v.webhookCheckedAt) })
            : t("viva.own.webhookWaiting")}
        </p>
        {!v.webhookCheckedAt && (
          <Button variant="ghost" disabled={busy} onClick={() => void refresh()}>
            {t("viva.own.webhookRefresh")}
          </Button>
        )}
      </div>
    )
  );
}

/**
 * Admin → Sales → Payments: the organisation's own Viva merchant account (ADR 0271). It enters
 * its credentials here (never through an assistant); Academy checks them with Viva and opens its
 * payment source in the account. The organisation then creates the webhook in its Viva dashboard
 * with the address shown, and Viva checks it. Shown where the platform lets it sell with its own account.
 */
export function OwnViva({ token, onChange }: { token: string; onChange?: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<OwnVivaView | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.ownViva(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.connected)) return null;

  const run = async (step: () => Promise<OwnVivaView>) => {
    setBusy(true);
    setError(null);
    try {
      setV(await step());
      onChange?.();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Viva checks the webhook address when it is created in the dashboard: read the state again afterwards. */
  const refresh = () => run(() => api.ownViva(token));
  const disconnect = async () => {
    if (!(await askConfirm(t("viva.own.disconnectConfirm")))) return;
    await run(() => api.disconnectOwnViva(token));
  };

  return (
    <Card className="space-y-3" data-testid="own-viva">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{t("viva.own.title")}</h2>
        {badgeElement(t, v)}
        {v.connected && v.live === false && <Badge tone="amber">{t("viva.own.demo")}</Badge>}
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("viva.own.about")}</p>
      {accountElement(t, v, dateTime)}
      {webhookElement(t, v, dateTime, busy, refresh)}
      {v.connected && (
        <label className="flex items-start gap-2 text-sm" data-testid="own-viva-klarna">
          <input
            type="checkbox"
            className="mt-1"
            checked={v.klarna}
            disabled={busy}
            onChange={(e) => void run(() => api.saveOwnVivaOptions(token, { klarna: e.target.checked }))}
          />
          <span>
            {t("viva.own.klarna")}
            <span className="block text-xs text-slate-500">{t("viva.own.klarnaHint")}</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {v.allowed && (
          <Button
            variant={v.connected ? "ghost" : "primary"}
            disabled={busy}
            onClick={() => setEditing(true)}
            data-testid="own-viva-open"
          >
            {t(v.connected ? "viva.own.change" : "viva.own.connect")}
          </Button>
        )}
        {v.connected && (
          <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
            {t("viva.own.disconnect")}
          </Button>
        )}
      </div>
      <OwnVivaDialog
        open={editing}
        token={token}
        onClose={() => setEditing(false)}
        onSaved={(saved) => {
          setV(saved);
          onChange?.();
        }}
      />
      <ErrorText error={error} />
    </Card>
  );
}
