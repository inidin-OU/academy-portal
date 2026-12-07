"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { AgeGroup, EngagementKind, MyAgeView, OrgMinorsView, PersonView } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { AGE_REQUIRED, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Age group and status (ADR 0216): their names, and the choices of a form. */
export function useAgeNames() {
  const { t } = useI18n();
  return {
    group: (g: AgeGroup) => t(`age.groups.${g}`),
    engagement: (e: EngagementKind) => t(`age.engagement.${e}`),
  };
}

/** What a person's organisation offers (from my own view: an administrator is of the same organisation). */
export function useAgeOptions(token: string | null) {
  const [view, setView] = useState<MyAgeView | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    void api.myAge(token).then(
      (v) => live && setView(v),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token]);
  return { ages: view?.ageOptions ?? [], engagements: view?.engagementOptions ?? [] };
}

/** The two choices of a form; a status younger people can't have is left out for the group chosen. */
export function AgeFields({
  value,
  onChange,
  ages,
  engagements,
  required = false,
}: {
  value: { ageGroup: AgeGroup | ""; engagement: EngagementKind | "" };
  onChange: (v: { ageGroup: AgeGroup | ""; engagement: EngagementKind | "" }) => void;
  ages: AgeGroup[];
  engagements: { key: EngagementKind; minAge: number }[];
  required?: boolean;
}) {
  const { t } = useI18n();
  const names = useAgeNames();
  const maxAge = value.ageGroup === "14_15" ? 15 : value.ageGroup === "16_17" ? 17 : 200;
  const fitting = engagements.filter((e) => e.minAge <= maxAge);
  return (
    <>
      <Field label={t("age.fields.age")} hint={t("age.fields.ageHint")}>
        <Select
          required={required}
          value={value.ageGroup}
          onChange={(e) => {
            const ageGroup = e.target.value as AgeGroup | "";
            const limit = ageGroup === "14_15" ? 15 : ageGroup === "16_17" ? 17 : 200;
            const keep = engagements.find((x) => x.key === value.engagement && x.minAge <= limit);
            onChange({ ageGroup, engagement: keep ? value.engagement : "" });
          }}
        >
          <option value="">{t("age.fields.choose")}</option>
          {ages.map((g) => (
            <option key={g} value={g}>
              {names.group(g)}
            </option>
          ))}
        </Select>
      </Field>
      {engagements.length > 0 && (
        <Field label={t("age.fields.engagement")}>
          <Select
            required={required}
            value={value.engagement}
            onChange={(e) => onChange({ ...value, engagement: e.target.value as EngagementKind | "" })}
          >
            <option value="">{t("age.fields.choose")}</option>
            {fitting.map((x) => (
              <option key={x.key} value={x.key}>
                {names.engagement(x.key)}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </>
  );
}

/** A person's age group in the people list: plain, and marked when under 18 or when the person said otherwise. */
export function AgeBadge({ person }: { person: Pick<PersonView, "ageGroup" | "engagement" | "ageConflict"> }) {
  const { t } = useI18n();
  const names = useAgeNames();
  if (!person.ageGroup && !person.engagement) return <Badge tone="amber">{t("age.people.unknown")}</Badge>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {person.ageGroup && (
        <Badge tone={person.ageGroup === "18_plus" ? "slate" : "brand"}>{names.group(person.ageGroup)}</Badge>
      )}
      {person.engagement && <Badge>{names.engagement(person.engagement)}</Badge>}
      {person.ageConflict && <Badge tone="amber">{t("age.people.conflict")}</Badge>}
    </span>
  );
}

/** An administrator sets a person's age group and status (Manage → People). */
export function PersonAge({ token, person, onSaved }: { token: string; person: PersonView; onSaved: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { ages, engagements } = useAgeOptions(token);
  const [value, setValue] = useState<{ ageGroup: AgeGroup | ""; engagement: EngagementKind | "" }>({
    ageGroup: person.ageGroup ?? "",
    engagement: person.engagement ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (person.external) return <p className="text-sm text-slate-500">{t("age.people.external")}</p>;
  const changed = value.ageGroup !== (person.ageGroup ?? "") || value.engagement !== (person.engagement ?? "");
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.setPersonAge(token, person.id, {
        ageGroup: value.ageGroup || null,
        engagement: value.engagement || null,
      });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3" data-testid="person-age">
      {person.ageConflict && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("age.people.conflictHint")}</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <AgeFields value={value} onChange={setValue} ages={ages} engagements={engagements} />
      </div>
      <ErrorText error={error} />
      <Button type="submit" variant="secondary" disabled={busy || !changed}>
        {t("age.people.save")}
      </Button>
    </form>
  );
}

/** My age group and status on my profile, with where they come from. */
export function MyAgeSection() {
  const { session } = useAuth();
  const { t } = useI18n();
  const names = useAgeNames();
  const [view, setView] = useState<MyAgeView | null>(null);
  useEffect(() => {
    if (!session) return;
    void api.myAge(session.token).then(setView, () => {});
  }, [session]);
  if (!view?.ageGroup) return null;
  return (
    <div className="space-y-1 text-sm" data-testid="my-age">
      <p>
        <span className="font-medium">{t("age.fields.age")}:</span> {names.group(view.ageGroup)}
        {view.engagement && (
          <>
            {" · "}
            <span className="font-medium">{t("age.fields.engagement")}:</span> {names.engagement(view.engagement)}
          </>
        )}
      </p>
      <p className="text-slate-500">{view.managed ? t("age.profile.managed") : t("age.profile.self")}</p>
      {view.conflict && <p className="text-amber-700 dark:text-amber-300">{t("age.profile.conflict")}</p>}
    </div>
  );
}

/**
 * Asked once after signing in, until answered (ADR 0216): my age group and, in an organisation, my
 * status. Until then the AI stays closed, and for free learners courses too (ADR 0304); everything
 * else works. A status my organisation preset is chosen already. Asked again when the API refuses a
 * course for want of it.
 */
export function AgeGate() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<MyAgeView | null>(null);
  const [value, setValue] = useState<{ ageGroup: AgeGroup | ""; engagement: EngagementKind | "" }>({
    ageGroup: "",
    engagement: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let live = true;
    const load = () =>
      void api.myAge(token).then(
        (v) => {
          if (!live) return;
          setView(v);
          setValue({ ageGroup: v.ageGroup ?? "", engagement: v.engagement ?? "" });
        },
        () => {},
      );
    load();
    // A course refused for want of the statement (ADR 0304): ask again right there.
    window.addEventListener(AGE_REQUIRED, load);
    return () => {
      live = false;
      window.removeEventListener(AGE_REQUIRED, load);
    };
  }, [token]);

  const open = !!view && view.needs.length > 0;
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  if (!token || !open || !view) return null;
  const platform = !view.managed;
  const presetBy = view.engagementSource && view.engagementSource !== "self";

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!value.ageGroup) return;
    setBusy(true);
    setError(null);
    try {
      setView(
        await api.saveMyAge(token!, {
          ageGroup: value.ageGroup,
          ...(value.engagement ? { engagement: value.engagement } : {}),
        }),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
      data-testid="age-gate"
    >
      <form onSubmit={save} className="space-y-4">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {t("age.gate.title")}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {platform ? t("age.gate.introPlatform") : t("age.gate.intro")}
          </p>
        </div>
        {platform ? (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              required
              checked={value.ageGroup === "18_plus"}
              onChange={(e) => setValue({ ageGroup: e.target.checked ? "18_plus" : "", engagement: "" })}
            />
            <span>{t("age.adult")}</span>
          </label>
        ) : (
          <div className="grid gap-3">
            <AgeFields
              value={value}
              onChange={setValue}
              ages={view.ageOptions}
              engagements={
                presetBy ? view.engagementOptions.filter((x) => x.key === view.engagement) : view.engagementOptions
              }
              required
            />
            {presetBy && <p className="text-xs text-slate-500">{t("age.gate.preset")}</p>}
          </div>
        )}
        <p className="text-xs text-slate-500">{t("age.gate.why")}</p>
        <ErrorText error={error} />
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !value.ageGroup || (!platform && !value.engagement)}>
            {busy ? t("age.gate.saving") : t("age.gate.save")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * Minors in training (ADR 0217), under Manage → Organisation: people under 18 may use the AI
 * features made for them, with their protections, once an administrator confirms two things and
 * names whom they can turn to. Placement and learning evidence for minors are a second switch.
 */
export function OrgMinorsCard({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<OrgMinorsView | null>(null);
  const [lawful, setLawful] = useState(false);
  const [providerAllows, setProviderAllows] = useState(false);
  const [contact, setContact] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void api.orgMinors(token).then(
      (v) => {
        if (!live) return;
        setView(v);
        setContact(v.contact ?? "");
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token]);
  if (!view) return null;
  const run = async (fn: () => Promise<OrgMinorsView>) => {
    setBusy(true);
    setError(null);
    try {
      setView(await fn());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-testid="org-minors">
      <div>
        <h2 className="font-semibold">{t("age.minors.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("age.minors.hint")}</p>
      </div>
      <p className="text-sm">{t("age.minors.count", { count: view.minors })}</p>
      {view.enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-emerald-700 dark:text-emerald-400">
            {t("age.minors.on", { when: view.enabledAt ? date(view.enabledAt) : "" })}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("age.minors.rules")}</p>
          <p className="text-sm">
            <span className="font-medium">{t("age.minors.contact")}:</span> {view.contact}
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void run(() => api.saveOrgMinors(token, { enabled: false }))}
          >
            {t("age.minors.switchOff")}
          </Button>
          <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <h3 className="text-sm font-semibold">{t("age.minors.assessmentTitle")}</h3>
            <p className="text-sm text-slate-500">{t("age.minors.assessmentHint")}</p>
            {!view.assessment.allowedByPlatform ? (
              <p className="text-sm text-amber-700 dark:text-amber-300">{t("age.minors.assessmentLocked")}</p>
            ) : view.assessment.enabled ? (
              <>
                <p className="text-sm text-emerald-700 dark:text-emerald-400">
                  {t("age.minors.assessmentOn", {
                    when: view.assessment.enabledAt ? date(view.assessment.enabledAt) : "",
                  })}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run(() => api.saveMinorAssessment(token, { enabled: false }))}
                >
                  {t("age.minors.assessmentOff")}
                </Button>
              </>
            ) : (
              <>
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  <span>{t("age.minors.assessmentCheck")}</span>
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || !checked}
                  onClick={() => void run(() => api.saveMinorAssessment(token, { enabled: true, checked }))}
                >
                  {t("age.minors.assessmentSwitchOn")}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.saveOrgMinors(token, { enabled: true, lawful, providerAllows, contact }));
          }}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("age.minors.off")}</p>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5" checked={lawful} onChange={(e) => setLawful(e.target.checked)} />
            <span>{t("age.minors.lawful")}</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={providerAllows}
              onChange={(e) => setProviderAllows(e.target.checked)}
            />
            <span>{t("age.minors.provider")}</span>
          </label>
          <Field label={t("age.minors.contact")} hint={t("age.minors.contactHint")}>
            <Input value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} />
          </Field>
          <Button type="submit" disabled={busy || !lawful || !providerAllows || !contact.trim()}>
            {t("age.minors.switchOn")}
          </Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}
