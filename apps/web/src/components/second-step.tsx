"use client";

import { useState, type FormEvent } from "react";
import type { AuthResponse, MfaChallenge } from "@academy/contracts";
import { AuthCard, Notice, OrDivider } from "@/components/auth-card";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { passkeyCancelled, passkeysSupported, signInWithPasskey } from "@/lib/passkeys";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The second step of a sign-in for people who switched on two-step sign-in: a code from their
 * authenticator app, one of their recovery codes, or one of their passkeys. People with a passkey
 * and no authenticator app are asked for the passkey (or a recovery code).
 */
export function SecondStep({
  challenge,
  onDone,
}: {
  challenge: MfaChallenge;
  onDone: (session: AuthResponse) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The passkey window closed without a passkey: perhaps it lives on another device. */
  const [passkeyMissed, setPasskeyMissed] = useState(false);
  const canUsePasskey = challenge.methods.includes("passkey") && passkeysSupported();
  const app = challenge.methods.includes("totp");

  async function run(fn: () => Promise<AuthResponse>) {
    setBusy(true);
    setError(null);
    setPasskeyMissed(false);
    try {
      onDone(await fn());
    } catch (err) {
      if (passkeyCancelled(err)) setPasskeyMissed(true);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api.verifySecondStep(challenge.ticket, code.trim()));
  };

  return (
    <AuthCard
      title={t("auth.mfa.title")}
      subtitle={
        recovery ? t("auth.mfa.recoverySubtitle") : app ? t("auth.mfa.subtitle") : t("auth.mfa.passkeySubtitle")
      }
    >
      <div className="space-y-5">
        {!app && !recovery && (
          <div className="space-y-3">
            {canUsePasskey ? (
              <Button
                className="w-full"
                disabled={busy}
                onClick={() => run(() => signInWithPasskey(undefined, challenge.ticket))}
              >
                {t("auth.passkey.signIn")}
              </Button>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">{t("auth.mfa.passkeyUnsupported")}</p>
            )}
            <ErrorText error={error} />
          </div>
        )}

        {(app || recovery) && (
          <form onSubmit={submit} className="space-y-4">
            <Field label={recovery ? t("auth.mfa.recoveryCode") : t("auth.mfa.code")}>
              <Input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoFocus
                autoComplete="one-time-code"
                {...(recovery
                  ? { maxLength: 20, placeholder: "xxxx-xxxx-xx" }
                  : { inputMode: "numeric", pattern: "[0-9 ]{6,7}", maxLength: 7, placeholder: "123456" })}
                className="text-center font-mono text-lg tracking-widest"
              />
            </Field>
            <ErrorText error={error} />
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? t("auth.login.submitting") : t("auth.mfa.submit")}
            </Button>
          </form>
        )}

        {app && canUsePasskey && (
          <>
            <OrDivider />
            <Button
              variant="secondary"
              className="w-full"
              disabled={busy}
              onClick={() => run(() => signInWithPasskey(undefined, challenge.ticket))}
            >
              {t("auth.passkey.signIn")}
            </Button>
            {passkeyMissed && <Notice tone="slate">{t("auth.passkey.notHere")}</Notice>}
          </>
        )}

        <div className="flex flex-col items-center gap-2 text-sm">
          <button
            type="button"
            className="text-brand-600 hover:underline"
            onClick={() => (setRecovery((r) => !r), setCode(""), setError(null))}
          >
            {app
              ? recovery
                ? t("auth.mfa.useApp")
                : t("auth.mfa.useRecovery")
              : recovery
                ? t("auth.mfa.usePasskey")
                : t("auth.mfa.useRecoveryPasskey")}
          </button>
          {/* A full load: the sign-in page may be the one showing this step. */}
          <a href="/login" className="text-slate-500 hover:underline">
            {t("auth.forgot.back")}
          </a>
        </div>
      </div>
    </AuthCard>
  );
}
