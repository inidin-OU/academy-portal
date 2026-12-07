"use client";

import { CommunityBoardView } from "@/components/community";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The exchange board (ADR 0082): every area this person may see, by audience. */
export default function CommunityPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl dark:text-white">
          {t("community.title")}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("community.intro")}</p>
      </div>
      <CommunityBoardView key={session.token} token={session.token} />
    </div>
  );
}
