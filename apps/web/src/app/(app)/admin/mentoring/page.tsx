"use client";

import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { PackageManager } from "@/components/mentoring/packages";

/** The organisation's mentoring packages and prices, set by its administrators. */
export default function AdminMentoringPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "manageFinance"))
    return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("nav.mentoringPrices")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("admin.pages.mentoring")}</p>
      </div>
      <PackageManager scope="all" />
    </div>
  );
}
