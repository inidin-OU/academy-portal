"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { HIGHLIGHT_END, HIGHLIGHT_START, type SearchHit } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { formatTime } from "@/components/video-player";
import { Button, Card, ErrorText, Input } from "@/components/ui";

/** Renders server-marked highlights as <mark> without ever interpreting the text as HTML. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(new RegExp(`(${HIGHLIGHT_START}[^${HIGHLIGHT_END}]*${HIGHLIGHT_END})`));
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith(HIGHLIGHT_START) ? (
          <mark key={i} className="rounded bg-amber-100 px-0.5 text-inherit dark:bg-amber-900/60">
            {p.slice(1, -1)}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  );
}

export default function SearchPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const [input, setInput] = useState(q);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInput(q);
    if (!session || q.trim().length < 2) return setHits(null);
    setError(null);
    api
      .search(session.token, q)
      .then((r) => setHits(r.hits))
      .catch((e) => setError(errorText(e)));
  }, [session, q, errorText]);

  function submit(e: FormEvent) {
    e.preventDefault();
    router.push(`/search?q=${encodeURIComponent(input.trim())}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("search.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("search.subtitle")}</p>
      </div>
      <form onSubmit={submit} className="flex gap-2" role="search">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          type="search"
          placeholder={t("search.placeholder")}
          aria-label={t("search.label")}
          autoFocus
        />
        <Button type="submit" disabled={input.trim().length < 2}>
          {t("common.search")}
        </Button>
      </form>
      <ErrorText error={error} />
      {q.trim().length < 2 && <p className="text-sm text-slate-500">{t("search.start")}</p>}
      {hits?.length === 0 && <p className="text-sm text-slate-500">{t("search.noResults", { query: q })}</p>}
      <ul className="space-y-3">
        {hits?.map((h) => (
          <li key={`${h.videoAssetId}-${h.startMs}`}>
            <Link href={`/learn/${h.courseId}/${h.learningObjectId}?t=${h.startMs}`}>
              <Card className="transition hover:border-brand-500">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 font-medium break-words">
                    {h.learningObjectTitle} <span className="font-normal text-slate-500">· {h.courseTitle}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-brand-600">
                    <span aria-hidden>▶ {formatTime(h.startMs)}</span>
                    <span className="sr-only">{t("search.playFrom", { time: formatTime(h.startMs) })}</span>
                  </span>
                </div>
                <p className="mt-2 text-sm break-words text-slate-600 dark:text-slate-400">
                  <Snippet text={h.snippet} />
                </p>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
