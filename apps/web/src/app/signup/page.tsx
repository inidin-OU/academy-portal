"use client";

import { deviceZone } from "@/lib/session-slot";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AuthCard, NewPasswordInput, Notice, passwordAcceptable } from "@/components/auth-card";
import { BetaCodeField, useBetaCodeRequired } from "@/components/beta-code-field";
import { AudienceChoice } from "@/components/organisation/audience-card";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import type { OrganisationAudience } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const toSlug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);

export default function SignupPage() {
  const { t, locale, maybe } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState({
    tenantName: "",
    tenantSlug: "",
    ownerName: "",
    ownerEmail: "",
    ownerPassword: "",
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [region, setRegion] = useState("");
  const [adult, setAdult] = useState(false);
  // The Terms for Organisations and the data processing agreement, accepted as a business (ADR 0260).
  const [terms, setTerms] = useState(false);
  // Whom it serves (ADR 0485): asked, not preset; for internal, that it informs its staff itself.
  const [audience, setAudience] = useState<OrganisationAudience | null>(null);
  const [staffInformed, setStaffInformed] = useState(false);
  const beta = useBetaCodeRequired();
  const [betaCode, setBetaCode] = useState("");
  // The organisation is made by the link in the email (ADR 0422): until then the page says where it went.
  const [sentTo, setSentTo] = useState<string | null>(null);

  // Data residency: where the organisation's data is stored (one cell per region).
  useEffect(() => {
    api
      .cells()
      .then((c) => {
        setRegions(c.regions);
        setRegion(c.self.region);
      })
      .catch(() => {});
  }, []);

  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.signup({
        ...form,
        locale,
        // The founder's zone becomes the organisation's to begin with (ADR 0535).
        ...(deviceZone() ? { timeZone: deviceZone()! } : {}),
        kind: "business",
        ownerAdult: adult,
        acceptTerms: terms,
        audience: audience ?? "internal",
        staffInformed: audience === "internal" && staffInformed,
        ...(region ? { region } : {}),
        ...(beta ? { betaCode: betaCode.trim() } : {}),
      });
      setSentTo(form.ownerEmail);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title={t("auth.signup.title")}
      subtitle={t("auth.signup.subtitle")}
      footer={
        <>
          {t("auth.signup.haveAccount")}{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/login">
            {t("auth.signup.signIn")}
          </Link>
          <p className="mt-2">
            <Link className="font-medium text-brand-600 hover:underline" href="/create-account">
              {t("auth.choose.other")}
            </Link>
          </p>
        </>
      }
    >
      {sentTo ? (
        <Notice>{t("auth.signup.sent", { email: sentTo })}</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {/* Only companies for now (ADR 0216); schools and others follow. */}
          <Field label={t("age.kindLabel")} hint={t("age.kindHint")}>
            <Select value="business" disabled aria-readonly>
              <option value="business">{t("age.kinds.business")}</option>
            </Select>
          </Field>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{t("auth.signup.audienceLabel")}</p>
            <p className="text-xs text-slate-500">{t("auth.signup.audienceHint")}</p>
            <AudienceChoice value={audience} onChange={setAudience} stacked />
          </div>
          {audience === "internal" && (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                required
                checked={staffInformed}
                onChange={(e) => setStaffInformed(e.target.checked)}
                data-testid="signup-staff-informed"
              />
              <span>{t("admin.organisation.audience.staffInformed")}</span>
            </label>
          )}
          <Field label={t("auth.signup.orgName")}>
            <Input
              required
              minLength={2}
              value={form.tenantName}
              onChange={(e) => {
                set("tenantName")(e.target.value);
                if (!slugEdited) set("tenantSlug")(toSlug(e.target.value));
              }}
              placeholder={t("auth.signup.orgNamePlaceholder")}
              autoComplete="organization"
            />
          </Field>
          <Field
            label={t("auth.signup.slug")}
            hint={t("auth.signup.slugHint", { example: toSlug(t("auth.signup.orgNamePlaceholder")) })}
          >
            <Input
              required
              pattern="[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?"
              minLength={3}
              value={form.tenantSlug}
              onChange={(e) => {
                setSlugEdited(true);
                set("tenantSlug")(e.target.value.toLowerCase());
              }}
            />
          </Field>
          <Field label={t("auth.signup.yourName")}>
            <Input
              required
              value={form.ownerName}
              onChange={(e) => set("ownerName")(e.target.value)}
              autoComplete="name"
            />
          </Field>
          <Field label={t("auth.email")}>
            <Input
              required
              type="email"
              value={form.ownerEmail}
              onChange={(e) => set("ownerEmail")(e.target.value)}
              autoComplete="email"
              placeholder={t("auth.emailPlaceholder")}
            />
          </Field>
          <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
            <NewPasswordInput
              required
              value={form.ownerPassword}
              onChange={(e) => set("ownerPassword")(e.target.value)}
            />
          </Field>
          {regions.length > 1 && (
            <Field label={t("auth.signup.region")} hint={t("auth.signup.regionHint")}>
              <Select value={region} onChange={(e) => setRegion(e.target.value)}>
                {regions.map((r) => (
                  <option key={r} value={r}>
                    {maybe(`auth.signup.regions.${r}`) ?? r}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {beta && <BetaCodeField value={betaCode} onChange={setBetaCode} />}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              required
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
              data-testid="signup-adult"
            />
            <span>{t("age.ownerAdult")}</span>
          </label>
          <div className="space-y-1">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                required
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
                data-testid="signup-terms"
              />
              <span>{t("auth.signup.acceptTerms")}</span>
            </label>
            <p className="pl-7 text-xs">
              <Link
                className="font-medium text-brand-600 hover:underline"
                href="/legal/organisations/terms"
                target="_blank"
              >
                {t("auth.signup.readTerms")}
              </Link>
              {" · "}
              <Link
                className="font-medium text-brand-600 hover:underline"
                href="/legal/organisations/dpa"
                target="_blank"
              >
                {t("auth.signup.readDpa")}
              </Link>
            </p>
          </div>
          <ErrorText error={error} />
          <Button
            type="submit"
            disabled={busy || !adult || !terms || !passwordAcceptable(form.ownerPassword)}
            className="w-full"
          >
            {busy ? t("auth.signup.submitting") : t("auth.signup.submit")}
          </Button>
          <p className="text-center text-xs text-slate-500">{t("auth.signup.terms")}</p>
        </form>
      )}
    </AuthCard>
  );
}
