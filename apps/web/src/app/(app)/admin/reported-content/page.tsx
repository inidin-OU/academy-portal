"use client";

import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { OrganisationNotices } from "@/components/content-notices";
import { PageHeading } from "@/components/ui";

/** Manage → Reported content (ADR 0332): reports about the organisation's content, decided here first. */
export default function ReportedContentPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "manageOrg")) return <p>{t("admin.notForYourRoles")}</p>;
  return (
    <div className="space-y-6">
      <PageHeading eyebrow={t("nav.sections.manage")} title={t("notices.admin.title")} />
      <OrganisationNotices key={session.token} token={session.token} />
    </div>
  );
}
