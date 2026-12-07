"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { isMfaChallenge, type AuthResponse, type MfaChallenge } from "@academy/contracts";
import { AuthCard } from "@/components/auth-card";
import { SecondStep } from "@/components/second-step";
import { buttonClass, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Opened from the sign-in email: exchanges the one-time link for a session. */
export default function MagicLinkPage() {
  const { signIn } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const started = useRef(false);

  const done = useCallback(
    (s: AuthResponse) => {
      signIn(s);
      router.replace("/home");
    },
    [signIn, router],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = fragmentParams().get("token") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    api.verifyMagicLink(token).then(
      (r) => (isMfaChallenge(r) ? setChallenge(r) : done(r)),
      (err) => setError(errorText(err)),
    );
  }, [done, errorText]);

  if (challenge) return <SecondStep challenge={challenge} onDone={done} />;

  return (
    <AuthCard title={error ? t("auth.magic.failed") : t("auth.magic.title")}>
      {error ? (
        <div className="space-y-4">
          <ErrorText error={error} />
          <Link href="/login" className={buttonClass("primary", "w-full")}>
            {t("auth.magic.newLink")}
          </Link>
        </div>
      ) : (
        <p className="text-center text-sm text-slate-500">{t("common.loading")}</p>
      )}
    </AuthCard>
  );
}
