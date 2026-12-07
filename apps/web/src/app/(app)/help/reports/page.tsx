"use client";

import { HelpTabs } from "@/components/help-tabs";
import { MyNotices } from "@/components/content-notices";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Help → My reports (ADR 0332): the content one reported and how each report stands. */
export default function MyReportsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("help.title")}</h1>
      <HelpTabs />
      <h2 className="text-lg font-semibold">{t("notices.mine.title")}</h2>
      <MyNotices token={session.token} />
    </div>
  );
}
