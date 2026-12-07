"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isMfaChallenge, type AuthResponse, type MfaChallenge } from "@academy/contracts";
import { AuthCard, NewPasswordInput, passwordAcceptable } from "@/components/auth-card";
import { SecondStep } from "@/components/second-step";
import { Button, ErrorText, Field } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

export default function ResetPasswordPage() {
  const { signIn } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  // Signed in with a start password from an administrator (see the login page).
  const [start, setStart] = useState(false);
  // Read once: in development React runs effects twice (StrictMode), and the second time the address no
  // longer holds the token. The same guard as auth/magic and auth/callback.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setStart(new URLSearchParams(window.location.search).get("start") === "1");
    setToken(fragmentParams().get("token") ?? "");
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.resetPassword(token, password);
      if (isMfaChallenge(result)) setChallenge(result);
      else done(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function done(session: AuthResponse) {
    signIn(session);
    router.replace("/home");
  }

  if (challenge) return <SecondStep challenge={challenge} onDone={done} />;

  return (
    <AuthCard
      title={t("auth.reset.title")}
      subtitle={start ? t("auth.reset.startSubtitle") : t("auth.reset.subtitle")}
      footer={
        <Link href="/login" className="text-brand-600 hover:underline">
          {t("auth.reset.newLink")}
        </Link>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("auth.newPassword")} hint={t("auth.passwordHint")}>
          <NewPasswordInput required value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy || !token || !passwordAcceptable(password)} className="w-full">
          {busy ? t("common.saving") : t("auth.reset.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}
