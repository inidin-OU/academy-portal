"use client";

/** What the AI setup's parts share: task groups, prices, amounts, a provider's model for a task, names, money and error texts. */
import { LLM_VENDOR_NAMES } from "@/components/integration-settings";
import { ApiRequestError } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import {
  AI_EFFORT_VENDORS,
  AI_PURPOSE_ROLE,
  AI_ROLE_STANDINS,
  type AiChatRole,
  type AiConnectionView,
  type AiEffort,
  type AiModelRole,
  type AiModelView,
  type AiPurpose,
  aiPurposes,
  aiRoleKind,
  type AiSetupView,
  type AiVendor,
} from "@academy/contracts";
import { useCallback } from "react";

export type Routes = Partial<Record<AiPurpose, string[]>>;
export type Efforts = Partial<Record<AiPurpose, AiEffort>>;
/** Whether a vendor's models take an effort (ADR 0416). */
export const thinks = (v: AiVendor) => AI_EFFORT_VENDORS.includes(v);
/** Runs a change and takes the set-up it returns; null when it worked, else the error to show. */
export type Apply = (fn: () => Promise<{ ai: AiSetupView }>) => Promise<string | null>;

/** The roles besides the text models: not every vendor offers them, and each has one price. */
export type OtherRole = "embeddings" | "transcription" | "speech";
export const isText = (r: AiModelRole): r is AiChatRole => aiRoleKind(r) === "chat";

/** The tasks whose providers a task without its own takes (AI_PURPOSE_DEFAULT). */
export type InheritFrom =
  `chat.${"default" | "companion"}` | `transcription.${"media" | "dictation"}` | `speech.${"narration" | "companion"}`;

export const MAIN = aiPurposes.filter((p) => /^(chat|lab)\./.test(p) && !p.startsWith("chat.studio."));
export const SPEECH = aiPurposes.filter((p) => /^(transcription|speech|pronunciation|voice)\./.test(p));
export const STUDIO = aiPurposes.filter((p) => p.startsWith("chat.studio."));

/** What a role's (input) price is per: tokens for text and embeddings, minutes of audio for speech recognition, characters for speech output. */
export const PRICE_LABEL: Record<AiModelRole, "inputPrice" | "pricePerMinute" | "pricePerMillionChars"> = {
  reasoning: "inputPrice",
  standard: "inputPrice",
  fast: "inputPrice",
  embeddings: "inputPrice",
  transcription: "pricePerMinute",
  speech: "pricePerMillionChars",
  pronunciation: "pricePerMinute",
  voice: "pricePerMinute",
};

/** A price or budget field: empty is "none". */
export const amount = (s: string): number | null => (s.trim() === "" ? null : Math.max(0, Number(s.replace(",", "."))));
export const shown = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

/** The model a provider would use for a task: the one of its role, or for text a stand-in role's. */
export function modelFor(c: AiConnectionView, purpose: AiPurpose): { model: AiModelView; standIn: boolean } | null {
  const role = AI_PURPOSE_ROLE[purpose];
  if (!isText(role)) {
    const m = c.models[role];
    return m ? { model: m, standIn: false } : null;
  }
  for (const r of AI_ROLE_STANDINS[role]) {
    const m = c.models[r];
    if (m) return { model: m, standIn: r !== role };
  }
  return null;
}

export function Done({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="text-sm text-green-700 dark:text-green-400" role="status">
      {text}
    </p>
  );
}

export function useVendorName() {
  const { t } = useI18n();
  return (v: AiVendor) =>
    v === "compatible"
      ? t("aiSetup.providers.ownServer")
      : v === "azure"
        ? "Azure AI Speech"
        : v === "elevenlabs"
          ? "ElevenLabs"
          : LLM_VENDOR_NAMES[v];
}

export function useMoney() {
  const { number } = useI18n();
  return (n: number) => number(n, { style: "currency", currency: "EUR" });
}

/**
 * The friendly error text, and for the provider's own answers what it said: the server names the
 * role whose model failed ("standard: …") or the task it can't give a provider ("routes.<task>: …"),
 * shown with the role's or task's label.
 */
export function useAiErrorText() {
  const { t } = useI18n();
  const errorText = useErrorText();
  return useCallback(
    (err: unknown) => {
      const text = errorText(err);
      if (
        !(err instanceof ApiRequestError) ||
        !err.message ||
        !["validation_failed", "integration_provider", "integration_key_invalid"].includes(err.code)
      )
        return text;
      const m = /^(reasoning|standard|fast|embeddings|transcription|speech): /.exec(err.message);
      const r = /^routes\.([a-z_.]+): /.exec(err.message);
      const detail = m
        ? `${t(`aiSetup.roles.${m[1] as AiModelRole}`)}: ${err.message.slice(m[0].length)}`
        : r && (aiPurposes as readonly string[]).includes(r[1]!)
          ? `${t(`aiSetup.purposes.${r[1] as AiPurpose}`)}: ${err.message.slice(r[0].length)}`
          : err.message;
      return `${text} (${detail})`;
    },
    [errorText, t],
  );
}
