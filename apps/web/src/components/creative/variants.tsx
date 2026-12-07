"use client";
import { useEffect, useRef, useState } from "react";
import type { CreativeVariant } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
export function CreativeVariants({
  token,
  spaceId,
  refresh,
  onOpen,
  onComplete,
}: {
  token: string;
  spaceId: string;
  refresh: number;
  onOpen: (id: string) => void;
  onComplete: () => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [jobs, setJobs] = useState<CreativeVariant[]>([]),
    [error, setError] = useState<string | null>(null),
    [reload, setReload] = useState(0);
  const pending = useRef(new Set<string>());
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const { variants } = await api.creative(token).variants(spaceId);
        if (!active) return;
        const finished = variants.some((j) => j.state === "done" && pending.current.has(j.id));
        pending.current = new Set(
          variants.filter((j) => j.state === "queued" || j.state === "working").map((j) => j.id),
        );
        setJobs(variants);
        setError(null);
        if (finished) onComplete();
        if (pending.current.size) timer = setTimeout(() => void load(), 2500);
      } catch (e) {
        if (active) setError(errorText(e));
      }
    };
    void load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [token, spaceId, refresh, reload, errorText, onComplete]);
  return (
    <section className="space-y-3" aria-label={t("creative.variants.title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t("creative.variants.title")}</h3>
        <Button variant="ghost" onClick={() => setReload((n) => n + 1)}>
          {t("creative.variants.reload")}
        </Button>
      </div>
      <ErrorText error={error} />
      {jobs.length ? (
        <Card>
          <ul className="space-y-3">
            {jobs.map((j) => (
              <li
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{j.title}</p>
                  <Badge>{t(`creative.variants.states.${j.state}`)}</Badge>
                  {j.state === "failed" && j.errorCode && (
                    <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
                      {t(`creative.variants.failures.${j.errorCode}`)}
                    </p>
                  )}
                </div>
                {j.artifactId && (
                  <Button variant="secondary" onClick={() => onOpen(j.artifactId!)}>
                    {t("creative.variants.open")}
                  </Button>
                )}
                {(j.state === "queued" || j.state === "working") && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      void api
                        .creative(token)
                        .cancelVariant(spaceId, j.id)
                        .then(
                          () => setReload((n) => n + 1),
                          (e) => setError(errorText(e)),
                        );
                    }}
                  >
                    {t("creative.variants.cancel")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">{t("creative.variants.limit")}</p>
        </Card>
      ) : (
        <p className="text-sm text-slate-500">{t("creative.variants.empty")}</p>
      )}
    </section>
  );
}
