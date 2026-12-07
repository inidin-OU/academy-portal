"use client";

import { PremiumPanel } from "@/components/premium";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Premium for the platform's own learners (ADR 0089). */
export default function PremiumPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("premium.title")}</h1>
        <p className="mt-1.5 max-w-3xl text-slate-500">{t("premium.subtitle")}</p>
      </div>
      <PremiumPanel token={session.token} />
    </div>
  );
}
