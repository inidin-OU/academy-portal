"use client";

/** The setup guide for a vendor's account and key. */
import { LLM_VENDOR_NAMES } from "@/components/integration-settings";
import { Steps } from "@/components/steps";
import { useI18n } from "@/lib/i18n";
import type { AiVendor } from "@academy/contracts";

// ── The setup guide ──────────────────────────────────────────────────────

const GUIDE_STEPS = ["account", "project", "key", "region", "limit", "dpa"] as const;

/** How to set up the vendor for the organisation, step by step (account, key, region, limit, contract). */
export function VendorGuide({ vendor, open }: { vendor: Exclude<AiVendor, "azure" | "elevenlabs">; open: boolean }) {
  const { t } = useI18n();
  const name = vendor === "compatible" ? t("admin.integrations.llmGuide.ownServer") : LLM_VENDOR_NAMES[vendor];
  return (
    <details
      open={open}
      className="rounded-xl border border-slate-200 px-4 py-3 text-sm dark:border-slate-800"
      data-testid="ai-vendor-guide"
    >
      <summary className="cursor-pointer font-medium">
        {t("admin.integrations.llmGuide.title", { vendor: name })}
      </summary>
      <p className="mt-2 text-slate-500">{t("admin.integrations.llmGuide.intro")}</p>
      <Steps
        className="mt-3"
        steps={GUIDE_STEPS.map((step) => ({
          label: t(`admin.integrations.llmGuide.steps.${step}`),
          text: t(`admin.integrations.llmGuide.${vendor}.${step}`),
        }))}
      />
    </details>
  );
}
