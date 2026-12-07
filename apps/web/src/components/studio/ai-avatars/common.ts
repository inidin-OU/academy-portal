/** What the AI avatar forms share: the modes, the scene shape and its keys, and asking before a run costs. */

import { type AiAvatar, type VideoProvider } from "@academy/contracts";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";

export type Mode = "video" | "template" | "agent";
export const SMALL = "px-2.5 py-1 text-xs";
export const ACTIVE = new Set(["queued", "running", "importing"]);

export interface Scene {
  key: number;
  avatar: AiAvatar | null;
  voiceId: string;
  script: string;
  background: string;
}

let sceneKey = 0;
export const newScene = (avatar: AiAvatar | null = null, voiceId = ""): Scene => ({
  key: ++sceneKey,
  avatar,
  voiceId,
  script: "",
  background: "",
});

/** Asks before anything is billed at the provider. */
export async function confirmCost(
  t: ReturnType<typeof useI18n>["t"],
  provider: VideoProvider,
  minutes: number | null,
  test = false,
) {
  if (test) return true;
  return askConfirm(
    minutes === null
      ? t("studio.ai.confirmCostUnknown", { provider: PROVIDER_NAMES[provider] })
      : t("studio.ai.confirmCost", { provider: PROVIDER_NAMES[provider], minutes: Math.max(1, Math.round(minutes)) }),
  );
}
