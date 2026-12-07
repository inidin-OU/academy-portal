"use client";

import type { PremiumView } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { Badge, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * "What Pro includes": open while the person chooses, folded to one line once they have Pro
 * (no waterfall pages); the purchase below stays as it is.
 */
export function WhatProIncludes({ view }: { view: PremiumView }) {
  const { t } = useI18n();
  const body = (
    <>
      {/* The AI features are free for everyone (ADR 0095); Pro sells functions, listed here once they exist. */}
      <p className="text-sm">{t("premium.aiFree", { count: view.dailyRequests })}</p>
      {view.features.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {view.features.map((f) => (
            <li key={f}>{t(`premium.features.${f}`)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">{t("premium.reworking")}</p>
      )}
    </>
  );
  if (view.active)
    return (
      <Fold
        testId="premium-what"
        title={t("premium.what")}
        count={view.features.length || undefined}
        aside={<Badge tone="green">{t("premium.activeBadge")}</Badge>}
      >
        {body}
      </Fold>
    );
  return (
    <Card className="space-y-3" data-testid="premium-what">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{t("premium.what")}</h2>
        <Badge>{t("premium.freeBadge")}</Badge>
      </div>
      {body}
    </Card>
  );
}
