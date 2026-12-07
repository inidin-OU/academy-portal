"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Opened from the sign-up email of an organisation (ADR 0422): the link proves the owner's address,
 * makes the organisation and its owner, and signs the owner in.
 */
export default function ConfirmSignupPage() {
  const { signIn } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // Once: in development React runs effects twice, and the link may be used only once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = fragmentParams().get("token") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setError("invalid_link");
      return;
    }
    api.confirmSignup(token).then(
      (session) => {
        signIn(session);
        router.replace("/home");
      },
      (err) => setError(errorText(err)),
    );
  }, [errorText, signIn, router]);

  return (
    <AuthCard
      title={t("auth.signupConfirm.title")}
      subtitle={error ? t("auth.signupConfirm.failed") : t("auth.signupConfirm.working")}
      footer={
        <Link href="/signup" className="text-brand-600 hover:underline">
          {t("auth.signupConfirm.again")}
        </Link>
      }
    >
      <ErrorText error={error === "invalid_link" ? t("auth.signupConfirm.noLink") : error} />
    </AuthCard>
  );
}
