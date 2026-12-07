"use client";

import type { KnowledgeUploadView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n, type FormatAt } from "@/lib/i18n";

export const mb = (bytes: number | null) =>
  bytes === null
    ? ""
    : bytes < 1048576
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
/** A file's day, in the viewer's zone (`formatAt` from useI18n, ADR 0535 addendum Z6). */
export const day = (f: FormatAt, iso: string | null) => (iso ? f(iso, { dateStyle: "medium" }) : "");

/** An upload's state as a badge (or the reason it was refused). */
export function UploadState({ upload }: { upload: KnowledgeUploadView }) {
  const { t, maybe } = useI18n();
  if (upload.status === "skipped" || upload.status === "failed")
    return (
      <span className="text-red-600">
        {(upload.statusReason && maybe(`knowledge.documents.reason.${upload.statusReason}`)) ||
          t(`knowledge.documents.status.${upload.status}`)}
      </span>
    );
  if (upload.held && upload.status === "quarantined") return <Badge tone="amber">{t("knowledge.uploads.held")}</Badge>;
  return (
    <Badge tone={upload.status === "ready" ? "green" : "slate"}>
      {t(`knowledge.documents.status.${upload.status}`)}
    </Badge>
  );
}
