"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { buttonClass, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Kept for this tab only while the person signs in first; gone once used. */
const KEY = "academy.email-change";

function takeToken(): string | null {
  const fromLink = fragmentParams().get("token");
  if (fromLink) {
    // Out of the address bar (and so out of the history) at once.
    window.history.replaceState(null, "", window.location.pathname);
    try {
      sessionStorage.setItem(KEY, fromLink);
    } catch {
      /* storage blocked (private mode): not kept */
    }
    return fromLink;
  }
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * Opened from the link sent to a new email address (ADR 0304): confirms it for the account signed
 * in here. The link alone does nothing; without a session the person signs in first and comes back.
 */
export default function EmailChangePage() {
  const { session, ready, signIn } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [token, setToken] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => setToken(takeToken()), []);

  useEffect(() => {
    if (!ready || !session || !token || started.current) return;
    started.current = true;
    api
      .confirmEmailChange(session.token, token)
      .then(
        (fresh) => {
          signIn(fresh);
          setDone(fresh.user.email);
        },
        (err) => setError(errorText(err)),
      )
      .finally(() => {
        try {
          sessionStorage.removeItem(KEY);
        } catch {
          /* storage blocked (private mode): nothing kept */
        }
      });
  }, [ready, session, token, signIn, errorText]);

  if (!ready || (session && token && !done && !error)) {
    return (
      <AuthCard title={t("account.emailChange.confirmTitle")}>
        <p className="text-center text-sm text-slate-500">{t("account.emailChange.confirming")}</p>
      </AuthCard>
    );
  }
  if (!session) {
    return (
      <AuthCard title={t("account.emailChange.confirmTitle")}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("account.emailChange.signInFirst")}</p>
          <Link href="/login?next=/auth/email-change" className={buttonClass("primary", "w-full")}>
            {t("account.emailChange.signIn")}
          </Link>
        </div>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={done ? t("account.emailChange.confirmTitle") : t("account.emailChange.failed")}>
      <div className="space-y-4">
        {done ? (
          <p className="text-sm">{t("account.emailChange.confirmed", { email: done })}</p>
        ) : (
          <ErrorText error={error ?? t("errors.invalid_link")} />
        )}
        <Link href="/account#security" className={buttonClass("primary", "w-full")}>
          {t("account.emailChange.toAccount")}
        </Link>
      </div>
    </AuthCard>
  );
}
