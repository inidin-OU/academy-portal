"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthMethods } from "@academy/contracts";
import { AuthCard, Notice, SignInHelp } from "@/components/auth-card";
import { betaCodeRequired } from "@/components/beta-code-field";
import { accountChoices } from "@/lib/account-choices";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { usePortal } from "@/lib/portal";

/**
 * The way to a new account from the sign-in page: a student account (learning) or an organisation's
 * account (offering learning content), each leading to its own sign-up page. Only the ways the platform
 * offers are shown; during the closed beta both need a beta code (ADR 0401). An organisation's own
 * portal (its address) has no sign-up: it goes to its sign-in.
 */
export default function CreateAccountPage() {
  const { t } = useI18n();
  const router = useRouter();
  const { context } = usePortal();
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (context.custom) router.replace("/login");
  }, [context.custom, router]);
  useEffect(() => {
    api.authMethods().then(
      (m) => (setMethods(m), setLoaded(true)),
      () => setLoaded(true),
    );
  }, []);

  const ways = accountChoices(methods);
  const card =
    "block rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-400 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 dark:border-slate-700 dark:hover:bg-slate-800";
  return (
    <AuthCard
      title={t("auth.choose.title")}
      subtitle={t("auth.choose.subtitle")}
      footer={
        <p>
          {t("auth.register.haveAccount")}{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/login">
            {t("auth.register.signIn")}
          </Link>
        </p>
      }
    >
      {!loaded ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : (
        <div className="space-y-3" data-testid="account-choices">
          {ways.student && (
            <Link href="/register" className={card} data-testid="choose-student">
              <span className="block font-semibold text-brand-600">{t("auth.choose.student")}</span>
              <span className="mt-1 block text-sm text-slate-600 dark:text-slate-300">
                {t("auth.choose.studentHint")}
              </span>
            </Link>
          )}
          {ways.organisation && (
            <Link href="/signup" className={card} data-testid="choose-organisation">
              <span className="block font-semibold text-brand-600">{t("auth.choose.organisation")}</span>
              <span className="mt-1 block text-sm text-slate-600 dark:text-slate-300">
                {t("auth.choose.organisationHint")}
              </span>
            </Link>
          )}
          {!ways.student && !ways.organisation && <Notice tone="slate">{t("auth.choose.closed")}</Notice>}
          {(ways.student || ways.organisation) && betaCodeRequired(methods) && (
            <Notice tone="slate">{t("auth.choose.beta")}</Notice>
          )}
          <p className="text-center text-xs text-slate-500">{t("auth.login.invitedHint")}</p>
          <SignInHelp methods={methods} part="create-an-account" />
        </div>
      )}
    </AuthCard>
  );
}
