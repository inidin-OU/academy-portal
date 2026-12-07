"use client";

import { useState } from "react";
import type { KnowledgeDocumentDetail, KnowledgePassagePage, KnowledgePassageView } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** One passage as text: its headings, then what it says. */
const asText = (p: KnowledgePassageView) => `${p.heading ? `## ${p.heading}\n\n` : ""}${p.text}`;

/**
 * What the portal keeps of a document, passage by passage and in full (not the search's excerpts),
 * for an administrator who checks that every row of a table or page arrived. Only for a released
 * document or one under review: before its analysis its passages may still hold names it removes.
 */
export function DocumentPassages({ token, doc }: { token: string; doc: KnowledgeDocumentDetail }) {
  if (!(doc.status === "ready" || doc.status === "review") || doc.passages === 0) return null;
  return <Passages token={token} id={doc.id} title={doc.title} total={doc.passages} />;
}

/** Collapsed until opened; loads a page at a time, and can save all passages as one text file. */
function Passages({ token, id, title, total }: { token: string; id: string; title: string; total: number }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [pages, setPages] = useState<KnowledgePassagePage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = pages.flatMap((p) => p.passages);
  const last = pages.at(-1);
  const more = last ? last.page * last.pageSize < last.total : true;

  const load = async (page: number) => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.knowledge.passages(token, id, page);
      setPages((p) => [...p.filter((x) => x.page < page), next]);
      return next;
    } catch (err) {
      setError(errorText(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const saveAll = async () => {
    setBusy(true);
    setError(null);
    try {
      const all: KnowledgePassageView[] = [];
      for (let page = 1; ; page++) {
        const next = await api.knowledge.passages(token, id, page);
        all.push(...next.passages);
        if (page * next.pageSize >= next.total) break;
      }
      saveBlob(
        new Blob([all.map(asText).join("\n\n---\n\n")], { type: "text/markdown;charset=utf-8" }),
        `${title.replace(/[\\/:*?"<>|]+/g, "_")}.passages.md`,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"
      data-testid="knowledge-passages"
      onToggle={(e) => {
        if ((e.target as HTMLDetailsElement).open && !pages.length) void load(1);
      }}
    >
      <summary className="cursor-pointer font-medium">{t("knowledge.passages.title", { count: total })}</summary>
      <p className="mt-2 text-xs text-slate-500">{t("knowledge.passages.intro")}</p>
      <ErrorText error={error} />
      <ol className="mt-2 space-y-2">
        {shown.map((p) => (
          <li key={p.seq} className="rounded border border-slate-100 p-2 dark:border-slate-800">
            <p className="text-xs text-slate-500">
              {t("knowledge.passages.number", { n: p.seq + 1 })}
              {p.heading && ` · ${p.heading}`}
            </p>
            <p className="mt-1 whitespace-pre-line break-words">{p.text}</p>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-2">
        {pages.length > 0 && more && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void load((last?.page ?? 0) + 1)}>
            {t("knowledge.passages.more")}
          </Button>
        )}
        {total > 0 && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void saveAll()}>
            {t("knowledge.passages.download")}
          </Button>
        )}
      </div>
    </details>
  );
}
