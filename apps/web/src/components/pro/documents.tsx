"use client";

/** Pro documents: one's own files the companion answers from. */

import { useEffect, useState } from "react";
import type { ProDocument } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useRun } from "./run";

/** Own documents the companion answers from (their text only; the file isn't kept). */
export function DocumentsPanel({ token }: { token: string }) {
  const { t, date, number } = useI18n();
  const { run, busy, error } = useRun();
  const [docs, setDocs] = useState<ProDocument[] | null>(null);
  useEffect(() => {
    void run(async () => setDocs((await api.pro.documents(token)).documents));
  }, [token, run]);
  if (!docs) return <ErrorText error={error} />;
  return (
    <Card className="max-w-3xl space-y-3">
      <p className="text-sm">{t("pro.documents.how")}</p>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm dark:border-slate-600">
        <input
          type="file"
          className="sr-only"
          accept=".pdf,.docx,.pptx,.md,.markdown,.txt,.html"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void run(async () => setDocs((await api.pro.uploadDocument(token, f)).documents));
          }}
        />
        {busy ? t("pro.documents.reading") : t("pro.documents.upload")}
      </label>
      <ErrorText error={error} />
      {!docs.length && <p className="text-sm text-slate-500">{t("pro.documents.none")}</p>}
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {docs.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{d.title}</span>{" "}
              <span className="text-xs text-slate-500">
                {d.filename} · {number(d.bytes / 1024, { maximumFractionDigits: 0 })} KB ·{" "}
                {t("pro.documents.passages", { count: d.passages })} · {date(d.createdAt)}
              </span>
            </span>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void run(async () => setDocs((await api.pro.deleteDocument(token, d.id)).documents))}
            >
              {t("pro.remove")}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
