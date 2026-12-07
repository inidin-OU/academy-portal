"use client";

import type { KnowledgeDocumentStatus, KnowledgeDocumentView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { ProgressNote } from "./people-note";

/**
 * A status's colour (ADR 0494): done green, waiting for a person amber, failed red, left out blue,
 * being read brand, waiting grey.
 */
export const statusTone = (s: KnowledgeDocumentStatus) =>
  s === "ready"
    ? "success"
    : s === "review" || s === "quarantined"
      ? "amber"
      : s === "failed"
        ? "red"
        : s === "excluded"
          ? "blue"
          : s === "processing"
            ? "brand"
            : "slate";

/** A document's status and what the portal is doing with it right now, for the list. */
export function DocumentState({ doc }: { doc: KnowledgeDocumentView }) {
  const { t } = useI18n();
  const busy = doc.status === "pending" && doc.stage;
  return (
    <>
      <Badge tone={busy ? "brand" : statusTone(doc.status)}>
        {busy ? t("knowledge.documents.analysing") : t(`knowledge.documents.status.${doc.status}`)}
      </Badge>
      {busy && (
        <span className="block text-xs text-slate-500" data-testid="knowledge-stage">
          {t(`knowledge.documents.stage.${doc.stage!}`)}
        </span>
      )}
      {doc.status === "pending" && !doc.stage && (
        <span className="block text-xs text-slate-500">{t("knowledge.documents.queued")}</span>
      )}
      {doc.partial && (
        <span className="ml-1" data-testid="knowledge-partial">
          <Badge tone="amber">{t("knowledge.documents.partial")}</Badge>
        </span>
      )}
      {doc.copyProtected && (
        <span
          className="ml-1"
          title={t("knowledge.documents.copyProtectedHint")}
          data-testid="knowledge-copy-protected-mark"
        >
          <Badge tone="slate">{t("knowledge.documents.copyProtected")}</Badge>
        </span>
      )}
      <ProgressNote doc={doc} />
    </>
  );
}

/**
 * What a document's status means and what is open, in words (ADR 0494): what the portal is doing,
 * why it waits, why a person should look at it, or why it was left out.
 */
export function StateExplained({ doc }: { doc: KnowledgeDocumentView & { access?: { known: boolean } } }) {
  const { t, maybe } = useI18n();
  const reason = doc.statusReason
    ? (maybe(`knowledge.documents.reason.${doc.statusReason}`) ?? doc.statusReason)
    : null;
  // Under review without a reason of its own: what it is about decides who reads it.
  const why =
    doc.status === "review" && !doc.statusReason
      ? doc.sensitivity === "confidential"
        ? t("knowledge.documents.why.confidential")
        : doc.restricted
          ? t("knowledge.documents.why.restricted")
          : null
      : null;
  const now =
    doc.status === "pending"
      ? doc.stage
        ? t(`knowledge.documents.stage.${doc.stage}`)
        : t("knowledge.documents.queued")
      : doc.status === "ready" && doc.handling === "search_only"
        ? t("knowledge.documents.now.readySearchOnly")
        : t(`knowledge.documents.now.${doc.status}`);
  return (
    <div className="space-y-1 text-sm" data-testid="knowledge-state">
      <p className="flex flex-wrap items-center gap-2">
        <DocumentState doc={doc} />
      </p>
      <p>{now}</p>
      {reason && <p className="text-slate-600 dark:text-slate-400">{reason}</p>}
      {why && <p className="text-slate-600 dark:text-slate-400">{why}</p>}
      {doc.status === "excluded" && doc.handling === "skip" && (
        <p className="text-slate-600 dark:text-slate-400">{t("knowledge.documents.handling.skipNote")}</p>
      )}
    </div>
  );
}
