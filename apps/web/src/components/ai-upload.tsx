"use client";

import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * Before a file is picked: whoever uploads says whether a model made it (ADR 0317). The file is
 * then marked as AI-generated wherever it is shown, and signed where its format allows. Files that
 * carry Content Credentials are recognised either way.
 */
export function AiUploadCheck({
  checked,
  onChange,
  disabled,
  className = "",
  label,
  hint,
}: {
  checked: boolean;
  onChange: (ai: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** Another wording, where it isn't about one file (a board's pictures, a package). */ label?: string;
  hint?: string;
}) {
  const { t } = useI18n();
  return (
    <label
      className={`flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 ${className}`}
      title={hint ?? t("common.aiUpload.hint")}
    >
      <input
        type="checkbox"
        className="mt-0.5 shrink-0"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid="ai-upload"
      />
      <span>{label ?? t("common.aiUpload.label")}</span>
    </label>
  );
}

/** Marks a file a model made: its uploader said so, or its own Content Credentials do. Always shown, also to learners. */
export function AiFileBadge({
  ai,
  className = "",
  label,
}: {
  ai?: boolean | null;
  className?: string;
  label?: string;
}) {
  const { t } = useI18n();
  if (!ai) return null;
  return (
    <span title={t("common.aiUpload.badgeHint")} data-testid="ai-file" className={`shrink-0 ${className}`}>
      <Badge tone="amber">{label ?? t("common.aiGeneratedPlain")}</Badge>
    </span>
  );
}
