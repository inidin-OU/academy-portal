"use client";

import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { TrashList } from "@/components/trash";
import { PageHeading } from "@/components/ui";

/** My content → Trash (ADR 0325): what the person deleted, for 30 days. */
export default function TrashPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  return (
    <div className="space-y-6">
      <PageHeading
        title={t("trash.title")}
        intro={t("trash.intro")}
        note={<p className="mt-2 max-w-3xl text-sm text-slate-500">{t("trash.personalHint")}</p>}
      />
      <TrashList key={session.token} token={session.token} which="mine" />
    </div>
  );
}
