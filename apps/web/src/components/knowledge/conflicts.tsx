"use client";

import { useEffect, useState } from "react";
import type { KnowledgeConflictView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Documents that contradict each other (ADR 0017): fixed at the source, or not a contradiction after all. */
export function ConflictsPanel({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [conflicts, setConflicts] = useState<KnowledgeConflictView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.knowledge.conflicts(token).then(
      (r) => live && setConflicts(r.conflicts),
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
    // errorText is recreated each render.
  }, [token, errorText]);

  const decide = async (id: string, status: "resolved" | "dismissed") => {
    setBusy(id);
    setError(null);
    try {
      await api.knowledge.decideConflict(token, id, status);
      setConflicts((c) => c?.filter((x) => x.id !== id) ?? null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (!conflicts?.length) return error ? <ErrorText error={error} /> : null;
  return (
    <section className="space-y-3" data-testid="knowledge-conflicts">
      <h2 className="text-lg font-semibold">{t("knowledge.conflicts.title")}</h2>
      <p className="max-w-3xl text-sm text-slate-500">{t("knowledge.conflicts.intro")}</p>
      <ErrorText error={error} />
      {conflicts.map((c) => (
        <Card key={c.id} className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {c.documents.map((d) => (
              <div key={d.id} className="min-w-0 text-sm">
                {d.link && /^https?:\/\//.test(d.link) ? (
                  <a
                    className="font-medium text-brand-600 hover:underline"
                    href={d.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {d.title}
                  </a>
                ) : (
                  <span className="font-medium">{d.title}</span>
                )}
                <span className="block text-xs text-slate-500">
                  {[
                    d.version && t("knowledge.conflicts.version", { version: d.version }),
                    d.modifiedAt && t("knowledge.conflicts.changed", { date: date(d.modifiedAt) }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            ))}
          </div>
          <p className="text-sm">{c.summary}</p>
          {c.aspects.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-slate-600 dark:text-slate-400">
              {c.aspects.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy === c.id} onClick={() => void decide(c.id, "resolved")}>
              {t("knowledge.conflicts.resolved")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy === c.id}
              onClick={() => void decide(c.id, "dismissed")}
            >
              {t("knowledge.conflicts.dismissed")}
            </Button>
          </div>
        </Card>
      ))}
    </section>
  );
}
