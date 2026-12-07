"use client";

import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

const NAMES: Record<string, string> = { heygen: "HeyGen", synthesia: "Synthesia" };

/** Marks a video as made with AI (always shown, also to learners). */
export function AiBadge({ provider }: { provider: string | null }) {
  const { t } = useI18n();
  if (!provider) return null;
  return (
    <span
      title={provider === "other" ? t("common.aiUpload.badgeHint") : t("common.aiGeneratedHint")}
      data-testid="ai-generated"
    >
      <Badge tone="amber">
        {provider === "other"
          ? t("common.aiGeneratedPlain")
          : t("common.aiGenerated", { provider: NAMES[provider] ?? provider })}
      </Badge>
    </span>
  );
}
