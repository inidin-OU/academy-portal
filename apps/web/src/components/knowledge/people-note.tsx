"use client";

import type { KnowledgeDocumentView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** A size in bytes as people read it (MB below a gigabyte, GB above). */
function size(bytes: number, locale: string): string {
  const gb = bytes >= 1024 ** 3;
  const value = bytes / (gb ? 1024 ** 3 : 1024 ** 2);
  return `${value.toLocaleString(locale, { maximumFractionDigits: value < 10 ? 1 : 0 })} ${gb ? "GB" : "MB"}`;
}

/** How far a document's reading is, while it is processing (ADR 0472): "120 MB of 1.2 GB read". */
export function ProgressNote({ doc }: { doc: KnowledgeDocumentView }) {
  const { t, locale } = useI18n();
  const p = doc.progress;
  if (!p || doc.status !== "processing") return null;
  const done = p.unit === "bytes" ? size(p.done, locale) : p.done.toLocaleString(locale);
  const total = p.total === null ? null : p.unit === "bytes" ? size(p.total, locale) : p.total.toLocaleString(locale);
  return (
    <span className="block text-xs text-slate-500" data-testid="knowledge-progress">
      {total === null
        ? t(`knowledge.documents.progress.${p.unit}SoFar`, { done })
        : t(`knowledge.documents.progress.${p.unit}`, { done, total })}
    </span>
  );
}

/**
 * What became of a document's people, of passages not kept and of what the reader couldn't read (ADR
 * 0466, 0472, 0479, 0511): counts only, never what was removed.
 */
export function PeopleNote({ doc }: { doc: KnowledgeDocumentView }) {
  const { t } = useI18n();
  const r = doc.redactions;
  const kinds = r
    ? (["names", "cells", "emails", "phones", "ibans", "logins", "special"] as const)
        .filter((k) => r[k] > 0)
        .map((k) => t(`knowledge.documents.removedKind.${k}`, { count: r[k] }))
    : [];
  // Left out before the rule of ADR 0466 (any personal data): its passages are gone, read again to apply it.
  const oldRule = doc.personalData === true && doc.people === null;
  // About people, kept as its structure only (ADR 0479).
  const structure = doc.peopleUse === "structure" && !doc.personalData;
  const gaps = doc.readGaps ?? [];
  if (!kinds.length && !doc.cutPassages && !doc.progress && !oldRule && !structure && !gaps.length) return null;
  const cut = doc.cutReason ? (`knowledge.documents.cut.${doc.cutReason}` as const) : "knowledge.documents.cutPassages";
  return (
    <div className="space-y-1 text-sm text-slate-600 dark:text-slate-400" data-testid="knowledge-people-note">
      <ProgressNote doc={doc} />
      {oldRule && <p>{t("knowledge.documents.oldRule")}</p>}
      {structure && <p>{t("knowledge.documents.structureOnly")}</p>}
      {kinds.length > 0 && <p>{t("knowledge.documents.peopleRemoved", { kinds: kinds.join(", ") })}</p>}
      {doc.cutPassages > 0 && <p>{t(cut, { count: doc.cutPassages })}</p>}
      {gaps.map((g) => (
        <p key={g.reason} data-testid="knowledge-read-gap">
          {t(`knowledge.documents.gap.${g.reason}`, { count: g.count })}
          {g.pages?.length ? ` ${t("knowledge.documents.gapPages", { pages: g.pages.join(", ") })}` : null}
        </p>
      ))}
    </div>
  );
}
