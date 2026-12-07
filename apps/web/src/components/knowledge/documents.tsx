"use client";
// The knowledge documents: searching, filtering and paging them, and the review list.
import { Fragment, useEffect, useState } from "react";
import {
  knowledgeDocTypes,
  knowledgeDocumentStatuses,
  type KnowledgeDocType,
  type KnowledgeDocumentPage,
  type KnowledgeDocumentStatus,
  type KnowledgeSourceView,
  type KnowledgeTopicView,
} from "@academy/contracts";
import { Button, Card, ErrorText, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ConflictsPanel } from "./conflicts";
import { LiveSearch } from "./live-search";
import { PassageSearch } from "./passage-search";
import { DocumentDetail } from "./document-detail";
import { DocumentState } from "./document-state";

/** Statuses while the portal works on a document: the list refreshes itself meanwhile. */
const ACTIVE = new Set<KnowledgeDocumentStatus>(["awaiting_content", "processing", "pending"]);
const REFRESH_MS = 5000;

/** Whether a document on the page is still being read or analysed. */
const anyActive = (data: KnowledgeDocumentPage | null) => data?.documents.some((d) => ACTIVE.has(d.status)) ?? false;

/** How many pages the list has (at least one). */
const pagesOf = (data: KnowledgeDocumentPage | null) => (data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1);

/** The documents of the knowledge sources; with `status` fixed, the review list. */
export function DocumentsPanel({
  token,
  sources,
  topics,
  review = false,
}: {
  token: string;
  sources: KnowledgeSourceView[];
  topics: KnowledgeTopicView[];
  review?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [filter, setFilter] = useState<{
    source?: string;
    status?: KnowledgeDocumentStatus;
    topic?: string;
    type?: KnowledgeDocType;
    q?: string;
  }>(review ? { status: "review" } : {});
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<KnowledgeDocumentPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    api.knowledge.documents(token, { ...filter, page }).then(
      (r) => live && setData(r),
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
    // errorText is recreated each render.
  }, [token, filter, page, version, errorText]);

  // While documents are read or analysed, the list follows what the portal is doing with them.
  const active = anyActive(data);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setVersion((v) => v + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active]);

  const pages = pagesOf(data);
  const set = (patch: typeof filter) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {review ? (
        <ConflictsPanel token={token} />
      ) : (
        <>
          <PassageSearch token={token} source={filter.source} sources={sources} />
          <LiveSearch token={token} />
        </>
      )}
      <p className="max-w-3xl text-sm text-slate-500">
        {review ? t("knowledge.review.intro") : t("knowledge.documents.intro")}
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Select
          aria-label={t("knowledge.documents.source")}
          value={filter.source ?? ""}
          onChange={(e) => set({ source: e.target.value || undefined })}
        >
          <option value="">{t("knowledge.documents.allSources")}</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        {!review && (
          <Select
            aria-label={t("knowledge.documents.statusLabel")}
            value={filter.status ?? ""}
            onChange={(e) => set({ status: (e.target.value || undefined) as KnowledgeDocumentStatus | undefined })}
          >
            <option value="">{t("knowledge.documents.allStatuses")}</option>
            {knowledgeDocumentStatuses.map((s) => (
              <option key={s} value={s}>
                {t(`knowledge.documents.status.${s}`)}
              </option>
            ))}
          </Select>
        )}
        <Select
          aria-label={t("knowledge.documents.topics")}
          value={filter.topic ?? ""}
          onChange={(e) => set({ topic: e.target.value || undefined })}
        >
          <option value="">{t("knowledge.documents.allTopics")}</option>
          {topics.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t("knowledge.documents.type")}
          value={filter.type ?? ""}
          onChange={(e) => set({ type: (e.target.value || undefined) as KnowledgeDocType | undefined })}
        >
          <option value="">{t("knowledge.documents.allTypes")}</option>
          {knowledgeDocTypes.map((x) => (
            <option key={x} value={x}>
              {t(`knowledge.documents.types.${x}`)}
            </option>
          ))}
        </Select>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: q.trim() || undefined });
          }}
        >
          <Input
            type="search"
            aria-label={t("knowledge.documents.search")}
            placeholder={t("knowledge.documents.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
      </div>
      <ErrorText error={error} />
      {data && data.documents.length === 0 && (
        <p className="text-sm text-slate-500">
          {review ? t("knowledge.review.empty") : t("knowledge.documents.empty")}
        </p>
      )}
      {data && data.documents.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2 font-medium">{t("knowledge.documents.title")}</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">{t("knowledge.documents.type")}</th>
                <th className="hidden px-4 py-2 font-medium lg:table-cell">{t("knowledge.documents.topics")}</th>
                <th className="px-4 py-2 font-medium">{t("knowledge.documents.statusLabel")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.documents.map((d) => (
                <Fragment key={d.id}>
                  <tr
                    className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${open === d.id ? "bg-slate-50 dark:bg-slate-800/50" : ""}`}
                    onClick={() => setOpen(open === d.id ? null : d.id)}
                  >
                    <td className="max-w-xs px-4 py-2">
                      <button
                        type="button"
                        className="text-left text-brand-600 hover:underline"
                        aria-expanded={open === d.id}
                        title={
                          open === d.id ? t("knowledge.documents.hideDetails") : t("knowledge.documents.showDetails")
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(open === d.id ? null : d.id);
                        }}
                      >
                        {d.title}
                      </button>
                      <span className="block truncate text-xs text-slate-500">{d.sourceName}</span>
                    </td>
                    <td className="hidden px-4 py-2 md:table-cell">
                      {d.docType ? t(`knowledge.documents.types.${d.docType}`) : "—"}
                    </td>
                    <td className="hidden px-4 py-2 lg:table-cell">{d.topics.map((x) => x.name).join(", ") || "—"}</td>
                    <td className="px-4 py-2">
                      <DocumentState doc={d} />
                    </td>
                  </tr>
                  {open === d.id && (
                    <tr className="bg-slate-50/60 dark:bg-slate-900/40">
                      <td colSpan={4}>
                        <DocumentDetail
                          token={token}
                          id={d.id}
                          version={version}
                          onDecided={() => setVersion((v) => v + 1)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {data && pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <Button type="button" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {t("knowledge.common.previous")}
          </Button>
          <span>{t("knowledge.documents.page", { page, pages })}</span>
          <Button type="button" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            {t("knowledge.common.next")}
          </Button>
        </div>
      )}
      {data && <p className="text-xs text-slate-500">{t("knowledge.documents.total", { count: data.total })}</p>}
    </div>
  );
}
