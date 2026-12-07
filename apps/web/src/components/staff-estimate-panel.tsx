"use client";

import { useEffect, useState } from "react";
import type { StaffEstimateView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The learning estimate for staff (ADR 0328): on until switched off, shown to others only once an
 * administrator or HR confirms that the organisation doesn't use it to evaluate performance (EU AI
 * Act Annex III No. 4(b)). Under Admin → Integrations → AI, and in the skill matrix the first time
 * it is used. `changed` tells the page to reload what it shows.
 */
export function StaffEstimatePanel({ token, changed }: { token: string; changed?: () => void }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<StaffEstimateView | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.staffEstimate(token).then(setView, (e) => setError(errorText(e)));
  }, [token, errorText]);

  async function set(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      setView(await api.setStaffEstimate(token, enabled));
      setConfirmed(false);
      changed?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3" data-testid="staff-estimate">
      <div>
        <h2 className="font-semibold">{t("aiFunctions.staffEstimate.title")}</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{t("aiFunctions.staffEstimate.intro")}</p>
      </div>
      {view && (
        <p className="text-sm font-medium" data-testid={`staff-estimate-${view.state}`}>
          {view.state === "shown"
            ? t("aiFunctions.staffEstimate.shown", {
                name: view.confirmation?.byName ?? t("aiFunctions.staffEstimate.someone"),
                date: view.confirmation ? date(view.confirmation.at) : "",
              })
            : t(view.state === "off" ? "aiFunctions.staffEstimate.off" : "aiFunctions.staffEstimate.unconfirmed")}
        </p>
      )}
      {view && view.state !== "shown" && (
        <div className="max-w-3xl space-y-2 rounded-xl border border-amber-300 p-3 text-sm dark:border-amber-700">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              data-testid="staff-estimate-confirmed"
            />
            <span>{t("aiFunctions.staffEstimate.confirm")}</span>
          </label>
          <p className="text-xs text-slate-500">{t("aiFunctions.staffEstimate.confirmHint")}</p>
        </div>
      )}
      {view && (
        <div className="flex flex-wrap gap-2">
          {view.state !== "shown" && (
            <Button
              type="button"
              disabled={busy || !confirmed}
              onClick={() => void set(true)}
              data-testid="staff-estimate-show"
            >
              {t("aiFunctions.staffEstimate.show")}
            </Button>
          )}
          {view.enabled && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void set(false)}
              data-testid="staff-estimate-off"
            >
              {t("aiFunctions.staffEstimate.switchOff")}
            </Button>
          )}
        </div>
      )}
      <p className="max-w-3xl text-xs text-slate-500">{t("aiFunctions.staffEstimate.note")}</p>
      <ErrorText error={error} />
    </Card>
  );
}
