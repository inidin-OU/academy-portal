"use client";

// The error page of a failed portal page: the mascot, a retry, and the error reported to the console (ADR 0368, 0669).
import { useEffect } from "react";
import { useParams, usePathname } from "next/navigation";
import { reportPageError } from "@/components/error-reports";
import { MascotErrorPage } from "@/components/mascot/error-page";
import { useI18n } from "@/lib/i18n";

/**
 * A page that failed (500), with the mascot's oops pose, a retry and a way back (ADR 0368). The
 * error itself is not shown: it may hold details meant for the logs only. It goes to the console's
 * events store, masked, with the page as its pattern (ADR 0669).
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const params = useParams();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- One report per error: the page it failed on is read once.
  useEffect(() => reportPageError(error, pathname ?? "/", params ?? {}), [error]);
  return (
    <MascotErrorPage title={t("mascot.error.title")} text={t("mascot.error.text")}>
      <button
        type="button"
        onClick={() => reset()}
        className="inline-flex rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        {t("mascot.error.retry")}
      </button>
    </MascotErrorPage>
  );
}
