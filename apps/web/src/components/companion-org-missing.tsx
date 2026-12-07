"use client";

import Link from "next/link";
import type { CompanionOrgMissing as Missing } from "@academy/contracts";
import { MoreHelp } from "@/components/more-help";
import { Card } from "@/components/ui";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Where an administrator sets each up: the AI providers, or the AI for learners. */
const WHERE: Record<Missing, string> = {
  model: "/admin/integrations#ai/providers",
  notOffered: "/admin/integrations#ai/learners",
};

/**
 * The AI learning companion would be the person's, but their organisation hasn't set it up (no
 * language model for it, or no AI for its learners): said instead of the companion vanishing, with
 * the way to set it up for administrators and to the administrators for everyone else. The
 * platform's own learners get PlatformNotSetUp instead, whose ticket reaches the platform.
 */
export function CompanionOrgMissing({ reason }: { reason: Missing | null }) {
  const { t } = useI18n();
  const { session } = useAuth();
  if (!reason) return null;
  return (
    <Card className="space-y-2" data-testid={`companion-org-missing-${reason}`}>
      <h2 className="font-semibold">{t("tickets.platformSetup.features.companionAi")}</h2>
      <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
        {t(reason === "model" ? "common.companionOrgModel" : "common.companionOrgNotOffered")}{" "}
        {can(session?.user, "manageOrg") ? (
          <Link href={WHERE[reason]} className="font-semibold text-teal-600 hover:underline">
            {t("common.companionOrgSetUp")}
          </Link>
        ) : (
          t("common.companionOrgAsk")
        )}
      </p>
      <MoreHelp to="companion" className="" />
    </Card>
  );
}
