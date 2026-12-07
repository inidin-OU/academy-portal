"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AuthResponse, MfaChallenge, SecondFactor } from "@academy/contracts";
import { AuthCard } from "@/components/auth-card";
import { SecondStep } from "@/components/second-step";
import { api } from "@/lib/api";
import { fragmentParams, sessionFromToken, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Where Google, Microsoft and GitHub sign-ins land. */
export default function SignInCallbackPage() {
  const { signIn } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = fragmentParams();
    window.history.replaceState(null, "", window.location.pathname);
    const token = params.get("token");
    const mfa = params.get("mfa");
    if (token) {
      const session = sessionFromToken(token);
      if (session) {
        // Pick up saved preferences (language) that the token doesn't carry.
        void api
          .account(token)
          .then(
            (a) => signIn({ token, user: a.user }),
            () => signIn(session),
          )
          .finally(() => router.replace("/home"));
        return;
      }
    }
    if (mfa) {
      // Two-step sign-in: the connected account was the first step.
      setChallenge({
        mfaRequired: true,
        ticket: mfa,
        methods: (params.get("methods") ?? "totp").split(",") as SecondFactor[],
      });
      return;
    }
    router.replace("/login");
  }, [signIn, router]);

  function done(s: AuthResponse) {
    signIn(s);
    router.replace("/home");
  }

  if (challenge) return <SecondStep challenge={challenge} onDone={done} />;

  return (
    <AuthCard title={t("auth.callback.signingIn")}>
      <p className="text-center text-sm text-slate-500">{t("common.loading")}</p>
    </AuthCard>
  );
}
