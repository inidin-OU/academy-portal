"use client";

import { useEffect, useState } from "react";
import type { MyResource } from "@academy/contracts";
import { useFileSize } from "@/components/course-files";
import { Badge, Card, ErrorText, Input, Select } from "@/components/ui";
import { api, apiUrl, saveBlob } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadThroughPass } from "@/lib/media-pass";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const SOURCES = ["course", "live", "mentoring"] as const;

/** Every file I have from my courses, live sessions and mentoring, to find and download again. */
export default function DownloadsPage() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const size = useFileSize();
  const [items, setItems] = useState<MyResource[] | null>(null);
  const [source, setSource] = useState<"" | MyResource["source"]>("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.myResources(session.token).then(
      (r) => setItems(r.resources),
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);

  async function fetchFile(r: MyResource) {
    if (!session) return;
    try {
      saveBlob(await api.downloadFile(session.token, r.url), r.name);
    } catch (e) {
      setError(errorText(e));
    }
  }

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (items ?? []).filter(
    (r) =>
      (!source || r.source === source) && words.every((w) => `${r.name} ${r.sourceTitle}`.toLowerCase().includes(w)),
  );
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("portal.downloads.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("portal.downloads.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {items === null ? (
        !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">{t("portal.downloads.empty")}</p>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-48 flex-1">
              <span className="sr-only">{t("portal.downloads.search")}</span>
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("portal.downloads.search")}
              />
            </label>
            <label className="w-full sm:w-56">
              <span className="sr-only">{t("portal.downloads.from")}</span>
              <Select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
                <option value="">{t("portal.downloads.allSources")}</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t(`portal.downloads.sources.${s}`)}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <p className="text-sm text-slate-500">{t("portal.downloads.count", { count: shown.length })}</p>
          <Card className="p-0">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((r) => (
                <li
                  key={`${r.source}:${r.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"
                >
                  <div className="min-w-0 flex-1 basis-64">
                    {r.signed ? (
                      <a
                        href={apiUrl(r.url)}
                        onClick={downloadThroughPass(session?.token, r.url)}
                        className="font-medium break-words text-brand-600 hover:underline"
                      >
                        {r.name}
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="text-left font-medium break-words text-brand-600 hover:underline"
                        onClick={() => void fetchFile(r)}
                      >
                        {r.name}
                      </button>
                    )}
                    <p className="mt-0.5 text-xs break-words text-slate-500">
                      {r.sourceTitle}
                      {r.uploadedBy && <> · {t("portal.downloads.by", { name: r.uploadedBy })}</>}
                    </p>
                  </div>
                  <Badge tone={r.source === "course" ? "brand" : r.source === "live" ? "green" : "amber"}>
                    {t(`portal.downloads.sources.${r.source}`)}
                  </Badge>
                  <span className="w-36 text-right text-xs text-slate-500 tabular-nums">
                    {size(r.sizeBytes)} · {date(r.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
