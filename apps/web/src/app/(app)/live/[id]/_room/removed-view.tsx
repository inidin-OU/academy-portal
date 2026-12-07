// The page for whoever a moderator removed from the live session.
"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";

export function RemovedView() {
  const { t } = useI18n();
  return (
    <Card className="mx-auto max-w-lg text-center">
      <p className="font-medium">{t("live.moderation.removedTitle")}</p>
      <p className="mt-1 text-sm text-slate-500">{t("live.moderation.removed")}</p>
      <Link href="/live" className="mt-4 inline-block text-sm text-brand-600 hover:underline">
        {t("live.back")}
      </Link>
    </Card>
  );
}
