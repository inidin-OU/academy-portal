"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, Notice } from "@/components/auth-card";
import { BetaCodeField, useBetaCodeRequired } from "@/components/beta-code-field";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A student or mentee creates an account on the platform, without an organisation: name and email
 * now, the password with the link we email. Organisations are joined later from their courses.
 */
export default function RegisterPage() {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adult, setAdult] = useState(false);
  const beta = useBetaCodeRequired();
  const [betaCode, setBetaCode] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.signUpAccount(name.trim(), email.trim(), locale, adult, beta ? betaCode.trim() : undefined);
      setSentTo(email.trim());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title={t("auth.register.title")}
      subtitle={t("auth.register.subtitle")}
      footer={
        <>
          <p>
            {t("auth.register.haveAccount")}{" "}
            <Link className="font-medium text-brand-600 hover:underline" href="/login">
              {t("auth.register.signIn")}
            </Link>
          </p>
          <p className="mt-2">
            <Link className="font-medium text-brand-600 hover:underline" href="/create-account">
              {t("auth.choose.other")}
            </Link>
          </p>
        </>
      }
    >
      {sentTo ? (
        <Notice>{t("auth.register.sent", { email: sentTo })}</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label={t("auth.register.name")}>
            <Input
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              autoFocus
            />
          </Field>
          <Field label={t("auth.email")}>
            <Input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("auth.emailPlaceholder")}
              autoComplete="email"
            />
          </Field>
          {beta && <BetaCodeField value={betaCode} onChange={setBetaCode} />}
          {/* The platform is open to adults for now (ADR 0216). */}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              required
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
              data-testid="register-adult"
            />
            <span>{t("age.adult")}</span>
          </label>
          <ErrorText error={error} />
          <Button type="submit" disabled={busy || !adult} className="w-full">
            {busy ? t("auth.register.submitting") : t("auth.register.submit")}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
