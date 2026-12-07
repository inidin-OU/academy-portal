"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { BadgeSummary } from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { topics } from "@academy/contracts";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { MascotStill } from "@/components/mascot";

/** The learner's Open Badges, and their own data export (GDPR Art. 15/20). */
export function MyBadgesCard({ token, tenantId, userId }: { token: string; tenantId: string; userId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [badges, setBadges] = useState<BadgeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.myBadges(token).then(
      (r) => setBadges(r.badges),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);
  useTopic(topics.user(tenantId, userId), (data) => {
    if ((data as { kind?: string }).kind === "badge") load();
  });

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
        {!!badges?.length && <MascotStill slot="pose.medal" size={36} />}
        {t("home.badges.title")}
      </h2>
      <ErrorText error={error} />
      {badges?.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <MascotStill slot="pose.empty-box" size={36} />
          {t("home.badges.empty")}
        </p>
      )}
      <ul className="space-y-2" data-testid="my-badges">
        {badges?.map((b) => (
          <li key={b.id} className="flex items-center gap-2 text-sm">
            <span aria-hidden>🏅</span>
            <Link href={`/badges/${b.id}`} className="font-medium hover:underline">
              {t(`badges.titles.${b.kind}`, { course: b.course })}
            </Link>
            {b.revoked && <Badge tone="amber">{t("home.badges.revoked")}</Badge>}
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        className="w-full text-xs"
        onClick={() =>
          api.exportMe(token).then(
            (blob) => saveBlob(blob, "academy-my-data.json"),
            (e) => setError(errorText(e)),
          )
        }
      >
        {t("home.badges.download")}
      </Button>
    </Card>
  );
}
