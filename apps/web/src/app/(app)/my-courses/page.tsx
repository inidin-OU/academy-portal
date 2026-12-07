"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { MyCourse } from "@academy/contracts";
import { DueLabel } from "@/components/course-card";
import { CourseCover } from "@/components/course-cover";
import { MemberCourseRequests } from "@/components/member-course-requests";
import { OwnedCourses } from "@/components/owned-courses";
import { ListToolbar, matches } from "@/components/summary-list";
import { TabBar, useTab } from "@/components/tabs";
import { Badge, buttonClass, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const TABS = ["active", "done", "archived"] as const;

function CourseRow({ item, index }: { item: MyCourse; index: number }) {
  const { t, date } = useI18n();
  const { course } = item;
  const open = item.state !== "archived";
  // A way's lesson when only a choice is open (ADR 0559), else the main path's.
  const next = item.nextStep?.learningObjectId ?? item.nextLearningObjectId;
  const href = item.state === "active" && next ? `/learn/${course.id}/${next}` : `/courses/${course.id}`;
  return (
    <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
      <div className="w-full shrink-0 overflow-hidden rounded-xl sm:w-40">
        <CourseCover
          coverUrl={course.coverUrl}
          index={index}
          className={`h-24 ${open ? "" : "opacity-60 grayscale"}`}
        />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <Link
              href={`/courses/${course.id}`}
              className="min-w-0 font-semibold break-words text-brand-600 hover:underline"
            >
              {course.title}
            </Link>
          ) : (
            <span className="min-w-0 font-semibold break-words text-slate-700 dark:text-slate-200">{course.title}</span>
          )}
          {item.state === "archived" && <Badge>{t("portal.courses.notOpen")}</Badge>}
          {item.state === "active" && course.dueAt && <DueLabel dueAt={course.dueAt} />}
        </div>
        {course.summary && <p className="line-clamp-2 text-sm text-slate-500">{course.summary}</p>}
        <div className="flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-brand-50 dark:bg-slate-800"
            role="progressbar"
            aria-valuenow={item.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={course.title}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-600 to-teal-500"
              style={{ width: `${item.percent}%` }}
            />
          </div>
          <span className="w-12 text-right text-xs text-slate-500 tabular-nums">{item.percent} %</span>
        </div>
        <p className="text-xs text-slate-500">
          {item.completedAt
            ? t("portal.courses.completedOn", { date: date(item.completedAt) })
            : item.lastActivityAt
              ? t("portal.courses.lastActive", { date: date(item.lastActivityAt) })
              : t("portal.courses.notStarted")}
          {item.notes > 0 && (
            <>
              {" · "}
              <Link href={`/notes?course=${course.id}`} className="hover:text-brand-600 hover:underline">
                {t("portal.courses.notes", { count: item.notes })}
              </Link>
            </>
          )}
        </p>
      </div>
      {open && (
        <Link
          href={href}
          className={buttonClass(
            item.state === "active" ? "primary" : "secondary",
            "shrink-0 self-start sm:self-center",
          )}
        >
          {item.state === "done" ? t("home.review") : item.percent > 0 ? t("home.continue") : t("home.start")}
        </Link>
      )}
    </Card>
  );
}

/** All my courses: those I'm working on, those I've finished (still open to review), and an archive. */
export default function MyCoursesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [tab, setTab] = useTab(TABS);
  const [items, setItems] = useState<MyCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.myCourses(session.token).then(
      (r) => setItems(r.courses),
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);

  const of = (state: MyCourse["state"]) => {
    const list = (items ?? []).filter((c) => c.state === state);
    // Due first, then the ones last worked on.
    return list.sort((a, b) => {
      const da = state === "active" && a.course.dueAt ? new Date(a.course.dueAt).getTime() : Infinity;
      const db = state === "active" && b.course.dueAt ? new Date(b.course.dueAt).getTime() : Infinity;
      if (da !== db) return da - db;
      return (b.completedAt ?? b.lastActivityAt ?? "").localeCompare(a.completedAt ?? a.lastActivityAt ?? "");
    });
  };
  const [query, setQuery] = useState("");
  const inTab = of(tab);
  // A search once the list is long (filters above long lists).
  const searchable = (items?.length ?? 0) > 10;
  const shown = searchable ? inTab.filter((c) => matches(query, c.course.title, c.course.summary)) : inTab;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("portal.courses.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("portal.courses.subtitle")}</p>
      </div>
      <MemberCourseRequests />
      <OwnedCourses />
      <TabBar
        tabs={TABS.map((id) => ({
          id,
          label: `${t(`portal.courses.tabs.${id}`)}${items ? ` (${of(id).length})` : ""}`,
        }))}
        value={tab}
        onChange={setTab}
      />
      {searchable && (
        <ListToolbar
          search={query}
          onSearch={setQuery}
          searchLabel={t("portal.courses.search")}
          count={inTab.length}
          shown={shown.length}
        />
      )}
      <ErrorText error={error} />
      {items === null ? (
        !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : shown.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">
            {inTab.length > 0 ? t("portal.courses.noMatch") : t(`portal.courses.empty.${tab}`)}
          </p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {shown.map((item, i) => (
            <li key={item.course.id}>
              <CourseRow item={item} index={i} />
            </li>
          ))}
        </ul>
      )}
      {tab === "archived" && shown.length > 0 && (
        <p className="text-sm text-slate-500">{t("portal.courses.archiveHint")}</p>
      )}
    </div>
  );
}
