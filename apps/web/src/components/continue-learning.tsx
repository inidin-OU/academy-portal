"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CourseProgress, CourseSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { DueLabel } from "./course-card";
import { CourseCover } from "./course-cover";
import { ShowMoreButton, useShowMore } from "./show-more";
import { buttonClass, Card } from "./ui";

/** The learner's courses with progress and a direct "Continue" to the next lesson. */
export function ContinueLearning({ token, courses }: { token: string; courses: CourseSummary[] }) {
  const { t } = useI18n();
  const [progress, setProgress] = useState<Record<string, CourseProgress>>({});

  useEffect(() => {
    let live = true;
    void Promise.all(
      courses.map((c) =>
        api
          .courseProgress(token, c.id)
          .then((r) => r.progress)
          .catch(() => null),
      ),
    ).then((list) => {
      if (!live) return;
      setProgress(Object.fromEntries(list.filter((p): p is CourseProgress => p !== null).map((p) => [p.courseId, p])));
    });
    return () => {
      live = false;
    };
  }, [token, courses]);

  // Unfinished courses with a due date first (earliest first), then in progress, not started, finished.
  const done = (c: CourseSummary) => (progress[c.id]?.percentComplete ?? 0) >= 100;
  const due = (c: CourseSummary) => (c.dueAt && !done(c) ? new Date(c.dueAt).getTime() : Infinity);
  const rank = (c: CourseSummary) => {
    const p = progress[c.id]?.percentComplete ?? 0;
    return p >= 100 ? 2 : p > 0 ? 0 : 1;
  };
  const sorted = [...courses].sort((a, b) => {
    const da = due(a);
    const db = due(b);
    if (da !== db) return da === Infinity ? 1 : db === Infinity ? -1 : da - db;
    return rank(a) - rank(b);
  });

  const percentOf = (c: CourseSummary) => Math.round(progress[c.id]?.percentComplete ?? 0);
  const hrefOf = (c: CourseSummary) => {
    const next = progress[c.id]?.nextStep?.learningObjectId ?? progress[c.id]?.nextLearningObjectId;
    return percentOf(c) < 100 && next ? `/learn/${c.id}/${next}` : `/courses/${c.id}`;
  };
  const actionOf = (percent: number) =>
    percent >= 100 ? t("home.review") : percent > 0 ? t("home.continue") : t("home.start");
  const featured = sorted.find((c) => percentOf(c) < 100);
  const rest = sorted.filter((c) => c !== featured);
  // The rest five at a time (no waterfall pages); "My courses" has them all.
  const capped = useShowMore(rest);
  const loaded = Object.keys(progress).length > 0;
  const stats = [
    {
      label: t("home.stats.lessonsDone"),
      value: Object.values(progress).reduce((n, p) => n + p.completedLearningObjectIds.length, 0),
      tone: "bg-teal-50 text-teal-600",
      icon: <path d="M20 6L9 17l-5-5" />,
    },
    {
      label: t("home.stats.inProgress"),
      value: courses.filter((c) => percentOf(c) > 0 && percentOf(c) < 100).length,
      tone: "bg-brand-50 text-brand-600",
      icon: (
        <>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
          <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
        </>
      ),
    },
    {
      label: t("home.stats.coursesDone"),
      value: courses.filter((c) => percentOf(c) >= 100).length,
      tone: "bg-amber-50 text-amber-600",
      icon: (
        <>
          <circle cx="12" cy="9" r="6" />
          <path d="M8.5 14L7 22l5-3 5 3-1.5-8" />
        </>
      ),
    },
  ];

  const bar = (c: CourseSummary, percent: number) => (
    <div
      className="h-2 flex-1 overflow-hidden rounded-full bg-brand-50"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={c.title}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-teal-600 to-teal-500"
        style={{ width: `${percent}%` }}
      />
    </div>
  );

  return (
    <div className="space-y-6" data-testid="continue-learning">
      {featured && (
        <div className="grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:grid-cols-[200px_1fr]">
          <div
            aria-hidden
            className="relative grid h-36 place-items-center bg-gradient-to-br from-brand-600 to-brand-500 sm:h-auto"
          >
            {featured.coverUrl && <CourseCover coverUrl={featured.coverUrl} className="absolute inset-0 h-full" />}
            <span className="relative grid size-16 place-items-center rounded-full bg-teal-500 text-white shadow-md">
              <svg viewBox="0 0 24 24" className="ml-1 size-7" fill="currentColor">
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
            </span>
          </div>
          <div className="min-w-0 p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-600">
                <span aria-hidden className="size-1.5 rounded-full bg-teal-500" />
                {t("home.continueTitle")}
              </span>
              {featured.dueAt && <DueLabel dueAt={featured.dueAt} />}
            </div>
            <Link
              href={`/courses/${featured.id}`}
              className="mt-3 block text-xl font-bold tracking-tight break-words text-brand-600 hover:underline sm:text-2xl"
            >
              {featured.title}
            </Link>
            {featured.summary && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{featured.summary}</p>}
            <div className="mt-5 flex items-center gap-3">
              {bar(featured, percentOf(featured))}
              <span className="w-12 text-right text-sm font-bold whitespace-nowrap text-brand-600">
                {percentOf(featured)} %
              </span>
            </div>
            <Link href={hrefOf(featured)} className={buttonClass("primary", "mt-5 px-5 py-2.5")}>
              {actionOf(percentOf(featured))} <span aria-hidden>→</span>
            </Link>
          </div>
        </div>
      )}
      {loaded && (
        <ul className="grid grid-cols-3 gap-3 sm:gap-4">
          {stats.map((s) => (
            <li key={s.label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-5">
              <span aria-hidden className={`grid size-10 place-items-center rounded-xl ${s.tone}`}>
                <svg
                  viewBox="0 0 24 24"
                  className="size-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {s.icon}
                </svg>
              </span>
              <p className="mt-3 text-2xl font-bold tracking-tight text-brand-600 tabular-nums sm:text-3xl">
                {s.value}
              </p>
              <p className="text-xs break-words text-slate-500 sm:text-sm">{s.label}</p>
            </li>
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <Card className="px-6 py-2">
          <ul className="divide-y divide-slate-100">
            {capped.shown.map((c, i) => {
              const percent = percentOf(c);
              const tone = ["bg-brand-600", "bg-teal-500", "bg-amber-400"][i % 3];
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <span
                    aria-hidden
                    className={`grid size-11 shrink-0 place-items-center rounded-xl text-white ${tone}`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
                      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/courses/${c.id}`}
                        className="min-w-0 font-semibold break-words text-brand-600 hover:underline"
                      >
                        {c.title}
                      </Link>
                      {c.dueAt && <DueLabel dueAt={c.dueAt} complete={percent >= 100} />}
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      {bar(c, percent)}
                      <span className="w-28 text-xs whitespace-nowrap text-slate-500">
                        {percent >= 100
                          ? t("home.completed")
                          : percent > 0
                            ? t("home.percentDone", { percent })
                            : t("home.notStarted")}
                      </span>
                    </div>
                  </div>
                  <Link href={hrefOf(c)} className={buttonClass("secondary", "shrink-0")}>
                    {actionOf(percent)}
                  </Link>
                </li>
              );
            })}
          </ul>
          {capped.hidden > 0 && (
            <div className="py-2">
              <ShowMoreButton hidden={capped.hidden} onClick={capped.more} testId="continue-learning-more" />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
