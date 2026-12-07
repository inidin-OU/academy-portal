"use client";

import { useState } from "react";
import type { LiveSearchResult } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Live search in the sources (ADR 0020), for administrators: what the sources hold right now, with
 * the connectors' own access, and whether the Academy has it yet. A source can be synced at once.
 */
export function LiveSearch({ token }: { token: string }) {
  const { t, maybe } = useI18n();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [result, setResult] = useState<LiveSearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [synced, setSynced] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api.knowledge.liveSearch(token, { q: q.trim() }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const sync = async (sourceId: string) => {
    try {
      await api.knowledge.syncSource(token, sourceId);
      setSynced((s) => [...s, sourceId]);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Card className="space-y-3" data-testid="live-search">
      <div>
        <h3 className="font-medium">{t("knowledge.live.title")}</h3>
        <p className="text-sm text-slate-500">{t("knowledge.live.intro")}</p>
      </div>
      <div className="flex gap-2">
        <Input
          type="search"
          aria-label={t("knowledge.live.title")}
          placeholder={t("knowledge.live.placeholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void search();
          }}
        />
        <Button type="button" variant="secondary" disabled={busy || q.trim().length < 2} onClick={() => void search()}>
          {busy ? t("knowledge.live.searching") : t("knowledge.live.search")}
        </Button>
      </div>
      <ErrorText error={error} />
      {result?.sources.length === 0 && <p className="text-sm text-slate-500">{t("knowledge.live.noSources")}</p>}
      {result?.sources.map((s) => (
        <div key={s.sourceId} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{s.name}</span>
            {!s.error && (
              <Button
                type="button"
                variant="ghost"
                className="px-2 py-1 text-xs"
                disabled={synced.includes(s.sourceId)}
                onClick={() => void sync(s.sourceId)}
              >
                {synced.includes(s.sourceId) ? t("knowledge.live.syncRequested") : t("knowledge.live.sync")}
              </Button>
            )}
          </div>
          {s.error && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {maybe(`knowledge.live.errors.${s.error}`) ?? t("knowledge.live.errors.other")}
              {s.detail && ` ${t("knowledge.live.errors.detail", { detail: s.detail })}`}
            </p>
          )}
          {!s.error && s.hits.length === 0 && <p className="text-xs text-slate-500">{t("knowledge.live.none")}</p>}
          <ul className="space-y-1">
            {s.hits.map((h) => (
              <li key={h.externalId} className="rounded border border-slate-200 p-2 text-sm dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {h.link && /^https?:\/\//.test(h.link) ? (
                    <a
                      className="font-medium text-brand-600 hover:underline"
                      href={h.link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {h.title}
                    </a>
                  ) : (
                    <span className="font-medium">{h.title}</span>
                  )}
                  <Badge tone={h.document?.status === "ready" ? "green" : h.document ? "slate" : "amber"}>
                    {h.document ? t(`knowledge.documents.status.${h.document.status}`) : t("knowledge.live.notHeld")}
                  </Badge>
                </div>
                {h.path && <p className="break-all text-xs text-slate-500">{h.path}</p>}
                {h.snippet && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{h.snippet}</p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}
