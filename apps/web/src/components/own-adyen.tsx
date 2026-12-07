"use client";
/** Admin → Sales → Payments: the organisation's own Adyen merchant account and its webhook (ADR 0273). */
import { useEffect, useState } from "react";
import type { OwnAdyenView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { OwnAdyenDialog } from "@/components/payments/own-adyen-dialog";
import { askConfirm } from "@/components/dialogs";
import { Copyable } from "@/components/payment-settings";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Explain } from "@/components/steps";

type I18n = ReturnType<typeof useI18n>;

/** The state badge: ready (green), connected but not ready (amber), or not connected. */
function badgeElement(t: I18n["t"], v: OwnAdyenView) {
  return (
    <Badge tone={v.ready ? "green" : v.connected ? "amber" : "slate"}>
      {t(v.ready ? "adyen.own.ready" : v.connected ? "adyen.own.notReady" : "adyen.own.notConnected")}
    </Badge>
  );
}

/** The connected account's details: merchant, key, when it was checked. */
function accountElement(t: I18n["t"], v: OwnAdyenView, dateTime: I18n["dateTime"]) {
  return (
    v.connected && (
      <ul className="space-y-0.5 text-sm">
        <li>{t("adyen.own.merchant", { name: v.merchantAccount ?? "" })}</li>
        <li>{t("adyen.own.key", { hint: v.keyHint ?? "" })}</li>
        {v.checkedAt && (
          <li className="text-xs text-slate-500">{t("adyen.own.checked", { date: dateTime(v.checkedAt) })}</li>
        )}
      </ul>
    )
  );
}

/** The webhook box: the address to create in the provider's dashboard, whether a webhook came, and asking again. */
function webhookElement(
  t: I18n["t"],
  v: OwnAdyenView,
  dateTime: I18n["dateTime"],
  busy: boolean,
  refresh: () => Promise<boolean>,
) {
  return (
    v.allowed && (
      <div
        className="space-y-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700"
        data-testid="own-adyen-webhook"
      >
        <p className="font-medium">{t("adyen.own.webhookTitle")}</p>
        <Explain text={t("adyen.own.webhookHow", { events: v.webhookEvents.join(", ") })} />
        <Copyable value={v.webhookUrl} label={t("adyen.own.webhookUrl")} />
        {v.connected && (
          <p
            className={v.webhookCheckedAt ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300"}
            role="status"
          >
            {v.webhookCheckedAt
              ? t("adyen.own.webhookChecked", { date: dateTime(v.webhookCheckedAt) })
              : t("adyen.own.webhookWaiting")}
          </p>
        )}
        {v.connected && !v.webhookCheckedAt && (
          <Button variant="ghost" disabled={busy} onClick={() => void refresh()}>
            {t("adyen.own.webhookRefresh")}
          </Button>
        )}
      </div>
    )
  );
}

/**
 * Admin → Sales → Payments: the organisation's own Adyen merchant account (ADR 0273). It
 * creates the standard webhook in its Customer Area with the address shown, then enters its
 * merchant account, Checkout API key and the webhook's HMAC key here (never through an assistant).
 * Academy checks the key; a webhook signed with the HMAC key makes the account ready. Shown where
 * the platform lets it sell with its own account.
 */
export function OwnAdyen({ token, onChange }: { token: string; onChange?: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<OwnAdyenView | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.ownAdyen(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.connected)) return null;

  const run = async (step: () => Promise<OwnAdyenView>) => {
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
  /** A signed webhook makes the account ready: read the state again to see whether one came. */
  const refresh = () => run(() => api.ownAdyen(token));
  const disconnect = async () => {
    if (!(await askConfirm(t("adyen.own.disconnectConfirm")))) return;
    await run(() => api.disconnectOwnAdyen(token));
  };

  return (
    <Card className="space-y-3" data-testid="own-adyen">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{t("adyen.own.title")}</h2>
        {badgeElement(t, v)}
        {v.connected && v.live === false && <Badge tone="amber">{t("adyen.own.test")}</Badge>}
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("adyen.own.about")}</p>
      {accountElement(t, v, dateTime)}
      {webhookElement(t, v, dateTime, busy, refresh)}
      {v.connected && (
        <label className="flex items-start gap-2 text-sm" data-testid="own-adyen-klarna">
          <input
            type="checkbox"
            className="mt-1"
            checked={v.klarna}
            disabled={busy}
            onChange={(e) => void run(() => api.saveOwnAdyenOptions(token, { klarna: e.target.checked }))}
          />
          <span>
            {t("adyen.own.klarna")}
            <span className="block text-xs text-slate-500">{t("adyen.own.klarnaHint")}</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {v.allowed && (
          <Button
            variant={v.connected ? "ghost" : "primary"}
            disabled={busy}
            onClick={() => setEditing(true)}
            data-testid="own-adyen-open"
          >
            {t(v.connected ? "adyen.own.change" : "adyen.own.connect")}
          </Button>
        )}
        {v.connected && (
          <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
            {t("adyen.own.disconnect")}
          </Button>
        )}
      </div>
      <OwnAdyenDialog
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
