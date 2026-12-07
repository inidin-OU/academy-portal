"use client";

import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFeatures } from "@/lib/features";
import { UploadsTab } from "@/components/knowledge/uploads";
import { MoreText } from "@/components/more-text";

/**
 * Trainers bring their own material into the organisation's knowledge (ADR 0400): files or a whole
 * folder into an upload area, each waiting for an administrator before it is used.
 */
export default function KnowledgeUploadsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const features = useFeatures();
  if (!session) return null;
  if (!can(session.user, "teach") && !can(session.user, "manageOrg"))
    return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
          {t("knowledge.uploads.pageTitle")}
        </h1>
        <MoreText text={t("knowledge.uploads.pageIntro")} className="mt-1 max-w-3xl text-sm text-slate-500" />
      </div>
      {features && !features.knowledgeSources && !features.companyKnowledge ? (
        <p className="text-sm text-slate-500">{t("knowledge.uploads.off")}</p>
      ) : (
        <UploadsTab token={session.token} admin={can(session.user, "manageOrg")} page />
      )}
    </div>
  );
}
