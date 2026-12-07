"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  isMfaChallenge,
  termlyPolicyUrl,
  type AuthResponse,
  type InvitationInfo,
  type MfaChallenge,
} from "@academy/contracts";
import { SecondStep } from "@/components/second-step";
import { AuthCard, NewPasswordInput, OrDivider, passwordAcceptable, SsoButtons } from "@/components/auth-card";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { privacyHref } from "@/lib/privacy-notices";

/** Opened from the invitation email: choose a password or use an existing account. */
export default function InvitationPage() {
  const { signIn } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  // Read once: in development React runs effects twice (StrictMode), and the second time the address no
  // longer holds the token. The same guard as auth/magic and auth/callback.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const tok = fragmentParams().get("token") ?? "";
    // Keep the token out of the address bar (and of screenshots and shared links).
    window.history.replaceState(null, "", window.location.pathname);
    setToken(tok);
    api.invitation(tok).then(
      (i) => {
        setInfo(i);
        setName(i.name);
      },
      () => setFailed(true),
    );
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Someone who already has an account with two-step sign-in confirms with their code.
      const result = await api.acceptInvitation(token, password, name.trim() || undefined);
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
  if (failed) {
    return (
      <AuthCard title={t("auth.invite.failed")}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("auth.invite.failedHint")}</p>
      </AuthCard>
    );
  }
  if (!info) {
    return (
      <AuthCard title={t("common.loading")}>
        <p className="text-center text-sm text-slate-500">{t("common.loading")}</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title={t("auth.invite.title", { organisation: info.organisation })}
      subtitle={
        <>
          {info.invitedBy
            ? t("auth.invite.invitedBy", { name: info.invitedBy, organisation: info.organisation })
            : t("auth.invite.invited", { organisation: info.organisation })}{" "}
          {t("auth.invite.signInAs", { email: info.email })}
        </>
      }
    >
      <div className="space-y-5">
        <form onSubmit={submit} className="space-y-4">
          <Field label={t("auth.invite.yourName")}>
            <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label={t("auth.invite.choosePassword")} hint={t("auth.passwordHint")}>
            <NewPasswordInput required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorText error={error} />
          <Button type="submit" disabled={busy || !passwordAcceptable(password)} className="w-full">
            {busy ? t("common.saving") : t("auth.invite.submit", { organisation: info.organisation })}
          </Button>
        </form>
        {info.methods.oauth.length > 0 && (
          <>
            <OrDivider />
            <p className="text-center text-sm text-slate-500">{t("auth.invite.orSso")}</p>
            <SsoButtons providers={info.methods.oauth} href={(p) => api.oauthStartUrl(p, token)} />
          </>
        )}
        <InvitationPrivacy info={info} />
      </div>
    </AuthCard>
  );
}

/** Who is responsible (ADR 0312): the organisation for the membership, the platform for the account and hosting. */
function InvitationPrivacy({ info }: { info: InvitationInfo }) {
  const { t } = useI18n();
  const source = info.privacy.source;
  // Before signing in there is no page to open for an own text (ADR 0350): it is shown here.
  const href = !source || "text" in source ? null : "url" in source ? source.url : termlyPolicyUrl(source.termlyId);
  return (
    <div className="space-y-1 text-center text-xs text-slate-500" data-testid="invitation-privacy">
      {info.privacy.html ? (
        <details className="text-left">
          <summary className="cursor-pointer text-center underline">
            {t("common.privacyLinks.organisation.membership", { organisation: info.organisation })}
          </summary>
          {/* Sanitised by the API on saving (ADR 0350). */}
          <div
            className="legal-text mt-2 max-h-80 overflow-y-auto rounded-lg border border-slate-200 p-3 text-sm"
            dangerouslySetInnerHTML={{ __html: info.privacy.html }}
          />
        </details>
      ) : href ? (
        <p>
          <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
            {t("common.privacyLinks.organisation.membership", { organisation: info.organisation })}
          </a>
        </p>
      ) : (
        <p>{t("common.privacyLinks.missingNamed", { organisation: info.organisation })}</p>
      )}
      <p>
        <a href={privacyHref()} target="_blank" rel="noopener noreferrer" className="underline">
          {t("common.privacyLinks.platform")}
        </a>
      </p>
    </div>
  );
}
