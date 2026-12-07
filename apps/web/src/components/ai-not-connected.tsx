"use client";

import Link from "next/link";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * Shown where an AI action would be: the organisation has no language model (only the AI learning
 * companion runs on the platform's), with a link to Admin → Integrations for administrators.
 */
export function AiNotConnected({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const admin = can(session?.user, "manageOrg");
  return (
    <p className={`text-sm text-slate-600 dark:text-slate-400 ${className}`} data-testid="ai-not-connected">
      {t("common.aiNotConnected")}{" "}
      {admin ? (
        <Link href="/admin/integrations" className="font-semibold text-teal-600 hover:underline">
          {t("common.aiConnectLink")}
        </Link>
      ) : (
        t("common.aiAskAdmin")
      )}
    </p>
  );
}
