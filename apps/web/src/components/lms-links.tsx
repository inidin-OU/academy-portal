"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, ErrorText } from "@/components/ui";
import { Fold } from "@/components/fold";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type View = Awaited<ReturnType<typeof api.lmsLinks>>;

/**
 * Learning platforms linked to the account (ADR 0429, point 8): link one with the code from a
 * course, remove a link, and answer "is this you?" for a launch waiting for it.
 */
export function LmsLinksFold({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<View | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.lmsLinks(token).then(setView, (e) => setError(errorText(e)));
  }, [token, errorText]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);
  const act = (p: Promise<unknown>) =>
    p.then(
      () => {
        setError(null);
        load();
      },
      (e) => setError(errorText(e)),
    );
  return (
    <Fold
      id="lms-links"
      title={t("account.lmsLinks.title")}
      meta={
        view?.requests.length
          ? t("account.lmsLinks.waiting", { count: view.requests.length })
          : t("account.lmsLinks.meta", { count: view?.links.length ?? 0 })
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-500">{t("account.lmsLinks.hint")}</p>
        {view?.requests.map((r) => (
          <div
            key={r.id}
            className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950"
            data-testid="lms-link-request"
          >
            <p className="font-medium">
              {t("account.lmsLinks.request", { course: r.course, organisation: r.organisation })}
            </p>
            <p className="text-xs text-slate-600">{dateTime(r.createdAt)}</p>
            <div className="flex gap-2">
              <Button onClick={() => act(api.answerLmsLink(token, r.id, "yes"))}>{t("account.lmsLinks.yes")}</Button>
              <Button variant="secondary" onClick={() => act(api.answerLmsLink(token, r.id, "no"))}>
                {t("account.lmsLinks.no")}
              </Button>
            </div>
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) void act(api.addLmsLink(token, code.trim()).then(() => setCode("")));
          }}
        >
          <input
            className="rounded-md border border-slate-300 px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-900"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD-EFGH-JKLM"
            aria-label={t("account.lmsLinks.code")}
          />
          <Button type="submit" variant="secondary">
            {t("account.lmsLinks.add")}
          </Button>
        </form>
        {view && view.links.length > 0 && (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {view.links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {l.organisation} · {dateTime(l.createdAt)}
                  {l.status === "blocked" ? ` · ${t("account.lmsLinks.blocked")}` : ""}
                </span>
                <Button variant="secondary" onClick={() => act(api.removeLmsLink(token, l.id))}>
                  {t("account.lmsLinks.remove")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <ErrorText error={error} />
      </div>
    </Fold>
  );
}
