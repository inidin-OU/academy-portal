// The live room's "Info" tab: the session's key facts.
"use client";

import Link from "next/link";
import type { LiveSession } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** Key facts, so everyone knows where they are: what it is, what it's about, who leads, when. */
export function SessionInfo({ session }: { session: LiveSession }) {
  const { t, time } = useI18n();
  return (
    <details
      open
      className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <summary className="cursor-pointer font-medium">{t("live.info.title")}</summary>
      <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_1fr]">
        <dt className="text-slate-500">{t("live.info.session")}</dt>
        <dd className="min-w-0 break-words font-medium">{session.title}</dd>
        {session.courseId && session.courseTitle && (
          <>
            <dt className="text-slate-500">{t("live.info.course")}</dt>
            <dd className="min-w-0 break-words">
              <Link href={`/learn/${session.courseId}`} className="text-brand-600 hover:underline">
                {session.courseTitle}
              </Link>
            </dd>
          </>
        )}
        <dt className="text-slate-500">{t("live.info.host")}</dt>
        <dd>{session.hostName}</dd>
        <dt className="text-slate-500">{t("live.info.when")}</dt>
        <dd>{time(session.startedAt ?? session.scheduledStart)}</dd>
      </dl>
      {session.description && (
        <p className="mt-3 whitespace-pre-line text-slate-600 dark:text-slate-400">{session.description}</p>
      )}
    </details>
  );
}
