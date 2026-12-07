"use client";

import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { TrashList } from "@/components/trash";
import { PageHeading } from "@/components/ui";

/** Manage → Trash (ADR 0325): the organisation's deleted content, for 60 days. */
export default function OrganisationTrashPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "manageOrg")) return <p>{t("admin.notForYourRoles")}</p>;
  return (
    <div className="space-y-6">
      <PageHeading eyebrow={t("nav.sections.manage")} title={t("trash.title")} intro={t("trash.adminIntro")} />
      <TrashList key={session.token} token={session.token} which="organisation" />
    </div>
  );
}
