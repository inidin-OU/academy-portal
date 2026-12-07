"use client";

/** What the administration's panels share: the feedback line and a panel's header. */
import { MoreText } from "@/components/more-text";
import { ErrorText } from "@/components/ui";
import { useErrorText } from "@/lib/use-error-text";
import { type ReactNode, useCallback, useState } from "react";

export function useFeedback() {
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<string | void>) => {
      setError(null);
      setNotice(null);
      try {
        const msg = await fn();
        if (msg) setNotice(msg);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [errorText],
  );
  const view = (
    <>
      <ErrorText error={error} />
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}
    </>
  );
  /** For background reloads: shows errors but keeps the current success message. */
  const quiet = useCallback(
    async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        setError(errorText(e));
      }
    },
    [errorText],
  );
  return { run, quiet, view, setError };
}

export function PanelHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-semibold">{title}</h2>
        {subtitle && <MoreText text={subtitle} className="mt-0.5 max-w-2xl text-sm text-slate-500" />}
      </div>
      {action}
    </div>
  );
}
