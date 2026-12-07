"use client";

import { useState } from "react";
import type { PersonTimeZones } from "@academy/contracts";
import { Button, ErrorText, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { deviceZone } from "@/lib/session-slot";
import { zoneOptions } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";
import { LanguagePicker } from "@/components/language-picker";
import { SpeechLimitHint } from "@/components/speech-limit-hint";

/** My account → Language & voice: the language, then the time zone (ADR 0535). */
export function LanguageAndTimeZone(props: { token: string; zones: PersonTimeZones; onSaved: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <LanguagePicker />
      <SpeechLimitHint audience="self" />
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <h3 className="font-medium">{t("account.timeZone")}</h3>
        <p className="mt-0.5 mb-2 text-sm text-slate-500">{t("account.timeZoneHint")}</p>
        <TimeZonePicker {...props} />
      </div>
    </>
  );
}

/**
 * My account → Language & voice (ADR 0535): the zone my times and my own deadlines count in. Automatic takes my
 * device's; a zone I choose stays when I travel. When my device says otherwise, a hint says so.
 */
export function TimeZonePicker({
  token,
  zones,
  onSaved,
}: {
  token: string;
  zones: PersonTimeZones;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { session, signIn } = useAuth();
  const errorText = useErrorText();
  const device = deviceZone();
  const [value, setValue] = useState(zones.chosen ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = zoneOptions(device);
  if (zones.chosen && !options.includes(zones.chosen)) options.unshift(zones.chosen);

  const save = async (timeZone: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.updateMe(token, { timeZone });
      setValue(timeZone ?? "");
      // The times on every page follow at once (ADR 0535 addendum Z6).
      if (session?.token === token) signIn({ ...session, user: { ...session.user, timeZone } });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="time-zone-picker">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label={t("account.timeZone")}
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          data-testid="time-zone-select"
        >
          <option value="">
            {device ? t("account.timeZoneAutomatic", { zone: device }) : t("account.timeZoneAutomaticUnknown")}
          </option>
          {options.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </Select>
        <Button
          variant="secondary"
          disabled={busy || value === (zones.chosen ?? "")}
          onClick={() => void save(value || null)}
        >
          {t("common.save")}
        </Button>
      </div>
      <p className="text-sm text-slate-500">{t("account.timeZoneInUse", { zone: zones.effective })}</p>
      {zones.chosen && device && device !== zones.chosen && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("account.timeZoneDevice", { device, zone: zones.chosen })}{" "}
          <Button variant="secondary" disabled={busy} onClick={() => void save(null)}>
            {t("account.timeZoneUseDevice")}
          </Button>
        </p>
      )}
      <ErrorText error={error} />
    </div>
  );
}
