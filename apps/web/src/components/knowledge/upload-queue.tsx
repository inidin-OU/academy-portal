"use client";

import { knowledgeUploadOrigins, type KnowledgeUploadOrigin } from "@academy/contracts";
import { Badge, Button, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { Queued } from "./uploads";
import { UploadState, mb } from "./upload-state";

/**
 * A file of an upload in the queue: its path and size, its kind (to choose while it waits), and how
 * far it is; a copy-protected PDF that was refused can be sent again with the rights confirmed (ADR 0534).
 */
export function QueueRow({
  item: q,
  onOrigin,
  onCopyProtected,
}: {
  item: Queued;
  onOrigin: (origin: KnowledgeUploadOrigin) => void;
  onCopyProtected: () => void;
}) {
  const { t } = useI18n();
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1 dark:border-slate-800">
      <span className="min-w-0 flex-1 truncate" title={q.path}>
        {q.path}
      </span>
      <span className="text-xs text-slate-500">{mb(q.file.size)}</span>
      {q.state === "waiting" ? (
        <Select
          className="w-auto py-0.5 text-xs"
          value={q.origin}
          onChange={(e) => onOrigin(e.target.value as KnowledgeUploadOrigin)}
          aria-label={t("knowledge.uploads.rights")}
        >
          {knowledgeUploadOrigins.map((o) => (
            <option key={o} value={o}>
              {t(`knowledge.uploads.originShort.${o}`)}
            </option>
          ))}
        </Select>
      ) : (
        <Badge tone="slate">{t(`knowledge.uploads.originShort.${q.origin}`)}</Badge>
      )}
      <span className="text-xs">
        {q.state === "sending" ? (
          `${Math.round(q.progress * 100)} %`
        ) : q.state === "refused" ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-red-600">{q.error}</span>
            {q.copyProtected && (
              <Button
                variant="secondary"
                className="px-2 py-0.5 text-xs"
                onClick={onCopyProtected}
                data-testid="upload-copy-protected"
              >
                {t("knowledge.uploads.copyProtectedConfirm")}
              </Button>
            )}
          </span>
        ) : q.upload ? (
          <UploadState upload={q.upload} />
        ) : (
          t("knowledge.uploads.waiting")
        )}
      </span>
    </li>
  );
}
