"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { deviceZone } from "@/lib/session-slot";
import { hoursEarlier, zoneOptions } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Admin → Organisation → Profile → General (ADR 0535): the organisation's time zone as a customer. Its plan month, its
 * statistics and its deadlines count in it, and new HR connections start in it. Saved on its own, after saying
 * how far the running month moves.
 */
export function TimeZoneCard({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.organisationProfile(token).then(
      (view) => {
        setSaved(view.timeZone);
        setValue(view.timeZone);
      },
      (err: unknown) => setError(errorText(err)),
    );
  }, [token, errorText]);
  const options = zoneOptions(deviceZone());
  if (saved && !options.includes(saved)) options.unshift(saved);
  const shift = saved ? hoursEarlier(saved, value, new Date()) : 0;
  const effect =
    shift > 0
      ? t("admin.organisation.timeZone.earlier", { zone: value, hours: shift })
      : shift < 0
        ? t("admin.organisation.timeZone.later", { zone: value, hours: -shift })
        : t("admin.organisation.timeZone.same", { zone: value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const view = await api.updateOrganisation(token, { timeZone: value });
      setSaved(view.timeZone);
      setValue(view.timeZone);
      setDone(true);
      setConfirming(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (saved === null) return <ErrorText error={error} />;
  return (
    <Card className="space-y-3" data-testid="organisation-time-zone">
      <form onSubmit={(e) => void save(e)} className="space-y-3">
        <Field label={t("admin.organisation.timeZone.label")} hint={t("admin.organisation.timeZone.hint")}>
          <Select
            value={value}
            disabled={busy}
            onChange={(e) => {
              setValue(e.target.value);
              setConfirming(false);
              setDone(false);
            }}
            data-testid="organisation-time-zone-select"
          >
            {options.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </Select>
        </Field>
        {confirming && <p className="text-sm text-amber-700 dark:text-amber-300">{effect}</p>}
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy || value === saved}>
            {confirming ? t("admin.organisation.timeZone.confirm") : t("common.save")}
          </Button>
          {done && <span className="text-sm text-slate-500">{t("common.saved")}</span>}
        </div>
        <ErrorText error={error} />
      </form>
    </Card>
  );
}
