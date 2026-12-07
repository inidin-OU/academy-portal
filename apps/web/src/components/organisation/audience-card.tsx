"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { OrganisationAudience, OrganisationAudienceView } from "@academy/contracts";
import { Notice } from "@/components/auth-card";
import { Badge, Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { forgetPrivacyNotice } from "@/lib/privacy-notices";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Admin → Organisation → Profile → General, on top (ADR 0485): whom the organisation serves, only its own
 * people or outsiders too. A global administrator confirms or changes it; going back to internal
 * shows first what that ends. An internal organisation may link its own employee privacy notice.
 */
export function OrganisationAudienceCard({ token }: { token: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [view, setView] = useState<OrganisationAudienceView | null>(null);
  const [choice, setChoice] = useState<OrganisationAudience | null>(null);
  const [informed, setInformed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const decides = can(session?.user, "grantRoles");

  useEffect(() => {
    api.organisationAudience(token).then(
      (v) => {
        setView(v);
        setChoice(v.audience);
      },
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  if (!view || !choice) return error ? <ErrorText error={error} /> : null;

  const leaving = view.audience === "external" && choice === "internal";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.setOrganisationAudience(token, { audience: choice, staffInformed: choice === "internal" && informed });
      // The menus and pages follow the new answer.
      forgetPrivacyNotice(token);
      window.location.reload();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4" data-testid="organisation-audience">
      <Heading view={view} />
      <form onSubmit={(e) => void save(e)} className="space-y-3">
        <AudienceChoice value={choice} disabled={!decides || busy} onChange={setChoice} />
        {choice === "internal" && (choice !== view.audience || !view.confirmation) && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              required
              checked={informed}
              disabled={!decides || busy}
              onChange={(e) => setInformed(e.target.checked)}
            />
            <span>{t("admin.organisation.audience.staffInformed")}</span>
          </label>
        )}
        {leaving && <Leaving view={view} />}
        <SaveRow
          view={view}
          decides={decides}
          disabled={busy || (choice === view.audience && Boolean(view.confirmation))}
        />
        <ErrorText error={error} />
      </form>
      {view.audience === "internal" && <EmployeeNotice token={token} />}
    </Card>
  );
}

/** The card's title with the current answer, and who confirmed it when. */
function Heading({ view }: { view: OrganisationAudienceView }) {
  const { t, date } = useI18n();
  return (
    <div className="space-y-1">
      <h2 className="flex items-center gap-2 font-semibold">
        {t("admin.organisation.audience.title")}
        <Badge tone={view.confirmation ? "green" : "amber"}>
          {view.confirmation
            ? t(`admin.organisation.audience.kinds.${view.audience}`)
            : t("admin.organisation.audience.unconfirmed")}
        </Badge>
      </h2>
      <p className="text-sm text-slate-500">{t("admin.organisation.audience.hint")}</p>
      {view.confirmation && (
        <p className="text-xs text-slate-500">
          {t("admin.organisation.audience.confirmedBy", {
            name: view.confirmation.byName ?? t("admin.organisation.audience.someone"),
            date: date(view.confirmation.at),
          })}
        </p>
      )}
    </div>
  );
}

/** Save or confirm, for a global administrator; others read who decides. */
function SaveRow({ view, decides, disabled }: { view: OrganisationAudienceView; decides: boolean; disabled: boolean }) {
  const { t } = useI18n();
  if (!decides) return <p className="text-xs text-slate-500">{t("admin.organisation.audience.globalAdminsOnly")}</p>;
  return (
    <Button type="submit" disabled={disabled}>
      {view.confirmation ? t("admin.organisation.audience.save") : t("admin.organisation.audience.confirm")}
    </Button>
  );
}

/** The two answers, with what each means. */
export function AudienceChoice({
  value,
  disabled,
  stacked,
  onChange,
}: {
  value: OrganisationAudience | null;
  disabled?: boolean;
  /** One below the other, for a narrow form. */
  stacked?: boolean;
  onChange: (v: OrganisationAudience) => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset className={stacked ? "grid gap-3" : "grid gap-3 md:grid-cols-2"}>
      <legend className="sr-only">{t("admin.organisation.audience.title")}</legend>
      {(["internal", "external"] as const).map((v) => (
        <label
          key={v}
          className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 has-[:checked]:border-teal-500 has-[:checked]:bg-teal-50 dark:border-slate-700 dark:has-[:checked]:bg-teal-950"
        >
          <input
            type="radio"
            name="organisation-audience"
            value={v}
            required
            checked={value === v}
            disabled={disabled}
            onChange={() => onChange(v)}
            className="mt-1"
            data-testid={`audience-${v}`}
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{t(`admin.organisation.audience.kinds.${v}`)}</span>
            <span className="mt-0.5 block text-sm text-slate-500">{t(`admin.organisation.audience.hints.${v}`)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** What going back to internal ends, and what goes on. */
function Leaving({ view }: { view: OrganisationAudienceView }) {
  const { t } = useI18n();
  const o = view.outside;
  return (
    <div className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <p className="font-medium">{t("admin.organisation.audience.leaving.title")}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {o.published && <li>{t("admin.organisation.audience.leaving.page")}</li>}
        {o.pricedOffers > 0 && <li>{t("admin.organisation.audience.leaving.prices", { count: o.pricedOffers })}</li>}
        <li>{t("admin.organisation.audience.leaving.noNew")}</li>
        {o.externalLearners > 0 && (
          <li>{t("admin.organisation.audience.leaving.learners", { count: o.externalLearners })}</li>
        )}
      </ul>
      {o.activeSubscriptions > 0 && (
        <p className="font-medium">
          {t("admin.organisation.audience.leaving.subscriptions", { count: o.activeSubscriptions })}
        </p>
      )}
    </div>
  );
}

/** An internal organisation's own employee privacy notice, linked in its members' notices; optional. */
function EmployeeNotice({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.organisationProfile(token).then(
      (v) => {
        const p = v.organisation.legal.privacy;
        setValue(p && "url" in p ? p.url : "");
      },
      () => setValue(""),
    );
  }, [token]);
  if (value === null) return null;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.updateOrganisation(token, { legal: { privacy: value.trim() || null } });
      forgetPrivacyNotice(token);
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700">
      <Field
        label={t("admin.organisation.audience.employeeNotice")}
        hint={t("admin.organisation.audience.employeeNoticeHint")}
      >
        <Input
          type="url"
          value={value}
          placeholder="https://…"
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
        />
      </Field>
      <Button type="submit" variant="secondary">
        {t("common.save")}
      </Button>
      {saved && <Notice>{t("admin.organisation.audience.employeeNoticeSaved")}</Notice>}
      <ErrorText error={error} />
    </form>
  );
}
