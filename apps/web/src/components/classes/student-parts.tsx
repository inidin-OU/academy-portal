"use client";

import type { StudentOverview } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Card } from "@/components/ui";
import { OverdueBadge, ProgressBar } from "@/components/classes";
import { Stats } from "@/components/kit-views";

const isDone = (c: StudentOverview["courses"][number]) => !!c.completedAt || c.percent >= 100;

/** The learner's numbers at a glance: courses, done, overdue, average best quiz score. */
export function StudentStats({ data }: { data: StudentOverview }) {
  const { t, number } = useI18n();
  const done = data.courses.filter(isDone).length;
  const overdue = data.courses.filter((c) => c.overdue && !isDone(c)).length;
  const average = data.quizzes.length
    ? data.quizzes.reduce((sum, q) => sum + q.bestScore, 0) / data.quizzes.length
    : null;
  return (
    <Stats
      items={[
        { label: t("classes.student.courses"), value: number(data.courses.length) },
        { label: t("classes.student.completed"), value: number(done) },
        { label: t("classes.overdue"), value: number(overdue) },
        {
          label: t("classes.student.averageScore"),
          value: average === null ? "–" : number(average, { style: "percent", maximumFractionDigits: 0 }),
        },
      ]}
    />
  );
}

export function StudentCourses({ courses }: { courses: StudentOverview["courses"] }) {
  const { t, date, relative, number } = useI18n();
  const pct = (p: number) => number(p / 100, { style: "percent" });
  return (
    <Card className="space-y-4">
      <h2 className="font-semibold">{t("classes.student.courses")}</h2>
      {courses.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.student.noCourses")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {courses.map((c) => {
            const done = isDone(c);
            return (
              <li key={c.courseId} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 basis-48 font-medium break-words">{c.title}</span>
                  {c.overdue && !done && <OverdueBadge />}
                  {done && <Badge tone="green">{t("classes.student.completed")}</Badge>}
                  <Badge>{t(`classes.student.via.${c.via}`)}</Badge>
                </div>
                <ProgressBar percent={c.percent} label={c.title} />
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
                  <span>
                    {done && c.completedAt
                      ? t("classes.student.completedOn", { date: date(c.completedAt) })
                      : t("classes.student.percentDone", { percent: pct(c.percent) })}
                  </span>
                  {c.dueAt && <span>{t("classes.courses.due", { date: date(c.dueAt) })}</span>}
                  <span>
                    {c.lastActivityAt
                      ? t("classes.student.lastActive", { when: relative(c.lastActivityAt) })
                      : t("classes.student.notStarted")}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function StudentQuizzes({ quizzes }: { quizzes: StudentOverview["quizzes"] }) {
  const { t, relative, number } = useI18n();
  const pct = (p: number) => number(p / 100, { style: "percent" });
  return (
    <Card className="min-w-0 space-y-3">
      <h2 className="font-semibold">{t("classes.student.quizzes")}</h2>
      {quizzes.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.student.noQuizzes")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {quizzes.map((q) => (
            <li key={q.learningObjectId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words font-medium">{q.title}</p>
                <p className="text-xs break-words text-slate-500">
                  {q.courseTitle} · {t("classes.student.attempts", { count: q.attempts })} · {relative(q.lastAt)}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums" title={t("classes.student.bestScore")}>
                <span className="sr-only">{t("classes.student.bestScore")} </span>
                {pct(Math.round(q.bestScore * 100))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function StudentBadges({ badges }: { badges: StudentOverview["badges"] }) {
  const { t, date } = useI18n();
  return (
    <Card className="min-w-0 space-y-3">
      <h2 className="font-semibold">{t("classes.student.badges")}</h2>
      {badges.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.student.noBadges")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {badges.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <span
                className={`min-w-0 flex-1 break-words font-medium ${b.revoked ? "text-slate-400 line-through" : ""}`}
              >
                {t(`badges.titles.${b.kind}`, { course: b.name })}
              </span>
              {b.revoked && <Badge tone="amber">{t("classes.student.revoked")}</Badge>}
              <span className="text-xs text-slate-500">{date(b.issuedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
