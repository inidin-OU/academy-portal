"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { CourseSummary } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge } from "./ui";
import { Stars } from "./rating";
import { CourseCover } from "./course-cover";

/** How close a due date is: past, within three days, or later. */
export function dueState(dueAt: string, now = Date.now()): "overdue" | "soon" | "later" {
  const ms = new Date(dueAt).getTime() - now;
  return ms < 0 ? "overdue" : ms < 3 * 86_400_000 ? "soon" : "later";
}

/** "Due 31 Jan", in red once the date has passed (unless the course is finished), amber when it's close. */
export function DueLabel({
  dueAt,
  complete = false,
  className = "",
}: {
  dueAt: string;
  complete?: boolean;
  className?: string;
}) {
  const { t, formatAt, dateTime, dayOf, today } = useI18n();
  const sameYear = dayOf(dueAt).slice(0, 4) === today().slice(0, 4);
  const day = formatAt(dueAt, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  const state = complete ? "later" : dueState(dueAt);
  const tone =
    state === "overdue"
      ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
      : state === "soon"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
        : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tone} ${className}`}
      title={dateTime(dueAt)}
    >
      {state === "overdue" ? t("home.overdue", { date: day }) : t("home.due", { date: day })}
    </span>
  );
}

export function CourseCard({ course, href, tags }: { course: CourseSummary; href: string; tags?: ReactNode }) {
  const { maybe } = useI18n();
  const status = maybe(`common.status.${course.status}`) ?? course.status;
  return (
    <Link
      href={href}
      className="group block min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
    >
      <CourseCover coverUrl={course.coverUrl} index={course.id.charCodeAt(0)} className="h-28" />
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-semibold break-words text-brand-600 group-hover:underline">{course.title}</h3>
          {/* Only drafts and archived courses need a label; published is the normal case. */}
          {course.status !== "published" && <Badge tone="amber">{status}</Badge>}
        </div>
        {course.summary && (
          <p className="mt-2 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{course.summary}</p>
        )}
        {(tags || course.dueAt || course.ratingCount > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {tags}
            {course.dueAt && <DueLabel dueAt={course.dueAt} />}
            <Stars average={course.ratingAverage} count={course.ratingCount} />
          </div>
        )}
      </div>
    </Link>
  );
}
