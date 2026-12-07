"use client";

import { useState } from "react";
import { knowledgeHandlings, type KnowledgeDocumentDetail, type KnowledgeHandling } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Statuses a handling can be chosen in: the document was read at least once. */
const CHOOSABLE = new Set(["pending", "ready", "review", "excluded", "skipped", "failed"]);

/**
 * How a document is handled (ADR 0494): the rules decide, it is skipped from now on (ticked by itself
 * when the rules leave it out), it is processed anyway (its people removed), or it is searched only,
 * a hit showing its names read live from the source.
 */
export function DocumentHandling({
  token,
  doc,
  onChanged,
}: {
  token: string;
  doc: KnowledgeDocumentDetail;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!CHOOSABLE.has(doc.status)) return null;

  const choose = async (handling: KnowledgeHandling) => {
    if (handling === doc.handling) return;
    const ask =
      handling === "search_only"
        ? t("knowledge.documents.handling.searchOnlyConfirm")
        : handling === "skip"
          ? t("knowledge.documents.handling.skipConfirm")
          : null;
    if (ask && !(await askConfirm(ask))) return;
    setBusy(true);
    setError(null);
    try {
      await api.knowledge.setHandling(token, doc.id, handling);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800" disabled={busy}>
      <legend className="px-1 text-sm font-medium">{t("knowledge.documents.handling.title")}</legend>
      <p className="text-xs text-slate-500">{t("knowledge.documents.handling.intro")}</p>
      <ErrorText error={error} />
      {knowledgeHandlings.map((h) => (
        <label
          key={h}
          className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-2 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 dark:border-slate-800 dark:has-[:checked]:bg-brand-700/20"
        >
          <input
            type="radio"
            name={`handling-${doc.id}`}
            value={h}
            checked={doc.handling === h}
            onChange={() => void choose(h)}
            className="mt-1"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">{t(`knowledge.documents.handling.${h}`)}</span>
            <span className="block text-xs text-slate-500">{t(`knowledge.documents.handling.${h}Hint`)}</span>
          </span>
        </label>
      ))}
      {doc.handling === "skip" && doc.handlingByRules && (
        <p className="text-xs text-slate-500">{t("knowledge.documents.handling.byRules")}</p>
      )}
    </fieldset>
  );
}
