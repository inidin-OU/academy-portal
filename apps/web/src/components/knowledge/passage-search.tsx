"use client";

import { useState } from "react";
import type { KnowledgeSearchHit, KnowledgeSearchResult } from "@academy/contracts";
import { Badge, Button, ErrorText, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { placeLabel } from "@/lib/knowledge-place";
import { useErrorText } from "@/lib/use-error-text";

const excerpt = (text: string) => (text.length > 280 ? `${text.slice(0, 280).trimEnd()}…` : text);

/**
 * Searches the passages of the organisation's released documents, by words and (with embeddings)
 * by meaning. With `onPick`, each hit's document can be chosen (the course wizard). With `source`,
 * only that source's documents are searched (the documents list's source filter); each hit names its
 * source, and a long passage can be read in full.
 */
export function PassageSearch({
  token,
  onPick,
  picked = [],
  source,
  sources = [],
}: {
  token: string;
  onPick?: (hit: KnowledgeSearchHit) => void;
  picked?: string[];
  source?: string;
  sources?: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const sourceName = sources.find((s) => s.id === source)?.name;
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [result, setResult] = useState<KnowledgeSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      // Without a choice to make (the documents list), it looks things up: documents searched only too (ADR 0495).
      setResult(await api.companyKnowledge.search(token, q.trim(), { limit: 10, source, lookup: !onPick }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="knowledge-search">
      {/* No form of its own: the search also sits inside the course wizard's form. */}
      <div className="flex gap-2">
        <Input
          type="search"
          aria-label={t("knowledge.search.label")}
          placeholder={t("knowledge.search.placeholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void search();
          }}
        />
        <Button type="button" variant="secondary" disabled={busy || q.trim().length < 2} onClick={() => void search()}>
          {busy ? t("knowledge.search.searching") : t("knowledge.search.search")}
        </Button>
      </div>
      <ErrorText error={error} />
      {result && (
        <>
          <p className="text-xs text-slate-500">
            {result.mode === "hybrid" ? t("knowledge.search.hybrid") : t("knowledge.search.textOnly")}
            {source && sourceName && ` · ${t("knowledge.search.onlySource", { name: sourceName })}`}
          </p>
          {result.hits.length === 0 && <p className="text-sm text-slate-500">{t("knowledge.search.none")}</p>}
          <ul className="space-y-2">
            {result.hits.map((h) => (
              <li key={h.chunkId} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0">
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
                    {h.heading && <span className="text-slate-500"> · {h.heading}</span>}
                    {placeLabel(h.location, t) && (
                      <span className="text-slate-500" data-testid="knowledge-hit-place">
                        {" "}
                        · {placeLabel(h.location, t)}
                      </span>
                    )}
                    {h.partial && (
                      <span className="text-amber-700 dark:text-amber-300" title={t("mentor.sources.partialHint")}>
                        {" "}
                        · {t("mentor.sources.partial")}
                      </span>
                    )}
                    {h.sourceName && (
                      <span className="block text-xs text-slate-500">
                        {t("knowledge.search.fromSource", { name: h.sourceName })}
                      </span>
                    )}
                    {h.names && (
                      <span className="block text-xs text-slate-500">{t(`knowledge.search.names.${h.names}`)}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={h.matchedBy === "both" ? "green" : "slate"}>
                      {t(`knowledge.search.matchedBy.${h.matchedBy}`)}
                    </Badge>
                    {onPick && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="px-2 py-1 text-xs"
                        disabled={picked.includes(h.documentId)}
                        onClick={() => onPick(h)}
                      >
                        {picked.includes(h.documentId) ? t("knowledge.search.picked") : t("knowledge.search.pick")}
                      </Button>
                    )}
                  </span>
                </div>
                <HitText text={h.text} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** A hit's passage: its start, and all of it on request (the search shows whole passages, not cut ones). */
function HitText({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="mt-1 whitespace-pre-line break-words text-slate-600 dark:text-slate-400">
        {open ? text : excerpt(text)}
      </p>
      {text.length > 280 && (
        <button
          type="button"
          className="mt-1 text-xs text-brand-600 hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t("knowledge.search.showLess") : t("knowledge.search.showAll")}
        </button>
      )}
    </>
  );
}
