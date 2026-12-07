"use client";

/** People: invitations, with the company sign-in an address belongs to. */
import { FormDialog } from "@/components/form-dialog";
import { Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { type Locale, LOCALE_NAMES, LOCALES, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { type AgeGroup, can, type EngagementKind, type Role, type SsoConnectionView } from "@academy/contracts";
import { useEffect, useState } from "react";
import { AgeFields, useAgeOptions } from "../age";
import { NewPasswordInput, passwordAcceptable } from "../auth-card";
import { SpeechLimitHint } from "../speech-limit-hint";
import { RolePicker, type User } from "./person";

// ── People: invitations, roles, data export, deletion ─────────────────────

/** The company sign-in that holds this address's domain (proven, active), if any. */
function companySignInFor(connections: SsoConnectionView[], email: string): SsoConnectionView | null {
  const at = email.lastIndexOf("@");
  const domain =
    at > 0
      ? email
          .slice(at + 1)
          .trim()
          .toLowerCase()
      : "";
  if (!domain.includes(".")) return null;
  return connections.find((c) => c.active && c.domains.some((d) => d.verifiedAt && d.domain === domain)) ?? null;
}

/**
 * Creating a person, in a window of its own; saving closes it and the list shows them. Local
 * accounts and company sign-in run side by side: an address in a proven domain signs in there, any
 * other gets a local account. The account is handed over by an invitation email or by a start
 * password the administrator passes on (for an external trainer, say).
 */
export function InviteDialog({
  open,
  onClose,
  token,
  me,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  me: User;
  onDone: (msg: string) => void;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const empty = { name: "", email: "", roles: ["student"] as Role[], locale };
  const [form, setForm] = useState<{
    name: string;
    email: string;
    roles: Role[];
    locale: Locale;
  }>(empty);
  // Age group and status (ADR 0216): asked here, else the person answers at the first sign-in.
  const [age, setAge] = useState<{ ageGroup: AgeGroup | ""; engagement: EngagementKind | "" }>({
    ageGroup: "",
    engagement: "",
  });
  const ageOptions = useAgeOptions(token);
  const [delivery, setDelivery] = useState<"email" | "password">("email");
  const [startPassword, setStartPassword] = useState("");
  // The organisation's company sign-ins, to say where an address signs in (only administrators of the sign-in see them).
  const [connections, setConnections] = useState<SsoConnectionView[]>([]);
  // The platform's switch for company sign-in (the API's companyOnly reads the same): switched off, every
  // address signs in with its local account. Unknown until asked, so it counts as on, as before.
  const [orgSignIn, setOrgSignIn] = useState(true);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api.sso.get(token).then(
      (r) => live && setConnections(r.connections),
      () => live && setConnections([]),
    );
    api.authMethods().then(
      (m) => live && setOrgSignIn(m.companySignIn),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open, token]);
  const company = orgSignIn ? companySignInFor(connections, form.email) : null;
  // Company sign-in only: a start password would never work (administrators keep the password way in).
  const passwordBlocked = !!company?.enforce && !can({ roles: form.roles }, "manageOrg");
  const byPassword = delivery === "password" && !passwordBlocked;
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setForm(empty);
    setAge({ ageGroup: "", engagement: "" });
    setDelivery("email");
    setStartPassword("");
    setError(null);
    onClose();
  };

  async function submit() {
    setError(null);
    try {
      const res = await api.inviteUser(token, {
        name: form.name.trim(),
        email: form.email.trim(),
        roles: form.roles,
        locale: form.locale,
        ...(age.ageGroup ? { ageGroup: age.ageGroup } : {}),
        ...(age.engagement ? { engagement: age.engagement } : {}),
        ...(byPassword ? { startPassword } : {}),
      });
      setForm(empty);
      setAge({ ageGroup: "", engagement: "" });
      setDelivery("email");
      setStartPassword("");
      onDone(
        res.invitation === "none"
          ? t("admin.people.create.created", { name: res.user.name })
          : res.invitation === "sent"
            ? t("admin.people.sent", { email: res.user.email })
            : t("admin.people.sendFailed", { name: res.user.name }),
      );
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={close}
      title={t("admin.people.inviteTitle")}
      onSubmit={submit}
      submitLabel={byPassword ? t("admin.people.create.submit") : t("admin.people.send")}
      submitDisabled={byPassword && !passwordAcceptable(startPassword)}
      error={error}
      dirty={!!form.name.trim() || !!form.email.trim()}
      testId="invite-form"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("admin.people.name")}>
          <Input
            required
            autoFocus
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder={t("admin.people.namePlaceholder")}
          />
        </Field>
        <Field label={t("admin.people.email")}>
          <Input
            required
            type="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            placeholder={t("auth.emailPlaceholder")}
          />
        </Field>
        {form.email.includes("@") && (
          <p className="text-sm text-slate-600 sm:col-span-2 dark:text-slate-400" data-testid="sign-in-path">
            {company
              ? t(company.enforce ? "admin.people.create.viaCompanyOnly" : "admin.people.create.viaCompany", {
                  name: company.name,
                  source: t(`admin.people.sources.${company.provider}`),
                })
              : t("admin.people.create.local")}
          </p>
        )}
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t("admin.people.roles")}</legend>
          <RolePicker
            value={form.roles}
            onChange={(roles) => setForm((f) => ({ ...f, roles }))}
            privileged={can(me, "grantRoles")}
          />
        </fieldset>
        <AgeFields value={age} onChange={setAge} ages={ageOptions.ages} engagements={ageOptions.engagements} required />
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("admin.people.create.handOver")}
          </legend>
          {(["email", "password"] as const).map((value) => {
            const disabled = value === "password" && passwordBlocked;
            return (
              <label
                key={value}
                className={`flex items-start gap-3 rounded-lg border border-slate-200 p-3 has-[:checked]:border-brand-500 dark:border-slate-700 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              >
                <input
                  type="radio"
                  name="person-hand-over"
                  value={value}
                  className="mt-1"
                  checked={value === "password" ? byPassword : !byPassword}
                  disabled={disabled}
                  onChange={() => setDelivery(value)}
                />
                <span>
                  <span className="block text-sm font-medium">{t(`admin.people.create.${value}`)}</span>
                  <span className="block text-sm text-slate-600 dark:text-slate-400">
                    {t(disabled ? "admin.people.create.passwordBlocked" : `admin.people.create.${value}Hint`)}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
        {byPassword && (
          <Field label={t("admin.people.password.new")}>
            <NewPasswordInput required value={startPassword} onChange={(e) => setStartPassword(e.target.value)} />
          </Field>
        )}
        <Field label={byPassword ? t("admin.people.create.language") : t("admin.people.emailLanguage")}>
          <Select value={form.locale} onChange={(e) => setForm((f) => ({ ...f, locale: e.target.value as Locale }))}>
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </Select>
        </Field>
        <SpeechLimitHint locale={form.locale} audience="person" className="sm:col-span-2" />
      </div>
    </FormDialog>
  );
}
