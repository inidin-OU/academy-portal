"use client";

import { AuthCard } from "@/components/auth-card";
import { useI18n } from "@/lib/i18n";

/**
 * The learning app's pairing link (ADR 0363): `/app/pair#v=1&c=<code>`. On a device with the app, the
 * system opens the app with this address and the page never loads. It shows only where the app isn't
 * installed; the code stays in the fragment, which no server ever receives, and this page reads nothing.
 */
export default function LearningAppPairPage() {
  const { t } = useI18n();
  return (
    <AuthCard title={t("portal.agents.appPair.title")}>
      <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
        <p>{t("portal.agents.appPair.body")}</p>
        <p>{t("portal.agents.appPair.notInstalled")}</p>
      </div>
    </AuthCard>
  );
}
