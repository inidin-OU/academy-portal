"use client";

import { useState, type FormEvent } from "react";
import type { OrganisationProfile } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n, type I18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** A country's name in the reader's language ("DE" → "Deutschland"), or the code when it has none. */
function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What the field says: the country typed, else the seat that stands in, else that numbers are read by their form only. */
function hintOf(typed: string, seat: string | null, locale: string, t: I18n["t"]): string {
  if (/^[A-Z]{2}$/.test(typed)) return t("admin.organisation.region.hint", { country: countryName(typed, locale) });
  return seat
    ? t("admin.organisation.region.hintSeat", { country: countryName(seat, locale) })
    : t("admin.organisation.region.hintNone");
}

/**
 * Admin → Organisation → Profile → General (ADR 0514): the country the organisation's texts come
 * from, for recognising phone numbers written the national way in questions to the AI and in its
 * knowledge documents. Saved on its own, apart from the page's form.
 */
export function RegionCard({ token, org }: { token: string; org: OrganisationProfile }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState(org.region ?? "");
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = value.trim().toUpperCase();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const view = await api.updateOrganisation(token, { region: typed || null });
      setSaved(view.organisation.region ?? "");
      setValue(view.organisation.region ?? "");
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3" data-testid="organisation-region">
      <form onSubmit={(e) => void save(e)} className="space-y-3">
        <Field label={t("admin.organisation.region.label")} hint={hintOf(typed, org.effectiveSeatCountry, locale, t)}>
          <Input
            maxLength={2}
            pattern="[A-Za-z]{2}"
            autoComplete="country"
            className="w-24 uppercase"
            value={value}
            disabled={busy}
            onChange={(e) => {
              setValue(e.target.value.toUpperCase().slice(0, 2));
              setDone(false);
            }}
            data-testid="organisation-region-input"
          />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy || typed === saved}>
            {t("common.save")}
          </Button>
          {done && <span className="text-sm text-slate-500">{t("common.saved")}</span>}
        </div>
        <ErrorText error={error} />
      </form>
    </Card>
  );
}
