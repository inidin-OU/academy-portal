"use client";

import Link from "next/link";
import { TabBar, useTab } from "@/components/tabs";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { CourseAnalytics, CourseDetail } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AreaChart, BarList, ChartCard, DataTable, StatTile, usePct } from "@/components/charts";
import { Badge, Card, ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { CourseRatingsPanel } from "@/components/rating";
import { BranchAnalyticsCard } from "@/components/analytics/branch-analytics";

const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

function Likelihood({ p }: { p: number }) {
  const { t } = useI18n();
  const pct = usePct();
  // Status colours always travel with a text label.
  const [tone, label] =
    p < 0.3
      ? (["amber", t("analytics.course.risk.high")] as const)
      : p < 0.6
        ? (["slate", t("analytics.course.risk.watch")] as const)
        : (["green", t("analytics.course.risk.ok")] as const);
  return (
    <span className="inline-flex items-center gap-2" title={t("analytics.course.likelihood", { percent: pct(p) })}>
      <Badge tone={tone}>{label}</Badge>
      <span className="tabular-nums text-slate-600 dark:text-slate-400">{pct(p)}</span>
    </span>
  );
}

const TABS = ["progress", "videos", "questions", "learners", "ratings"] as const;

export default function CourseAnalyticsPage() {
  const back = usePathname().startsWith("/admin/") ? "/admin/analytics" : "/analytics";
  const { courseId } = useParams<{ courseId: string }>();
  const { session } = useAuth();
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const pct = usePct();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [a, setA] = useState<CourseAnalytics | null>(null);
  // The error itself, put into words when shown: the language may still be loading when it arrives.
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [tab, setTab] = useTab(TABS);

  useEffect(() => {
    if (!session) return;
    api
      .getCourse(session.token, courseId)
      .then((r) => setCourse(r.course))
      .catch(() => {});
    api
      .courseAnalytics(session.token, courseId)
      .then((r) => setA(r.analytics))
      .catch((e) => setError({ cause: e }));
  }, [session, courseId]);

  if (error) return <ErrorText error={errorText(error.cause)} />;
  if (!a) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;

  /** Risk reasons in the reader's language (codes from the API; older servers send English only). */
  const reasons = (l: CourseAnalytics["atRisk"][number]): string[] =>
    l.why
      ? l.why.map((w) => {
          switch (w.code) {
            case "inactive":
              return t("analytics.course.factors.inactive", { count: w.days });
            case "lowProgress":
              return t("analytics.course.factors.lowProgress");
            case "lowScore":
              return t("analytics.course.factors.lowScore", { percent: pct(w.score) });
            case "failures":
              return t("analytics.course.factors.failures", { count: w.count });
          }
        })
      : l.factors;

  return (
    <div className="space-y-6">
      <Link href={back} className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        {t("analytics.course.back")}
      </Link>
      <h1 className="text-2xl font-bold tracking-tight break-words text-brand-600 sm:text-3xl">
        {course?.title ?? t("analytics.course.fallbackTitle")}
      </h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label={t("analytics.course.learners")} value={a.learners} note={t("analytics.course.learnersHint")} />
        <StatTile
          label={t("analytics.course.finished")}
          value={pct(a.completionRate)}
          note={t("analytics.course.finishedHint")}
        />
        <StatTile
          label={t("analytics.course.progress")}
          value={pct(a.averageProgress)}
          note={t("analytics.course.progressHint")}
        />
      </div>

      <TabBar
        tabs={TABS.map((id) => ({ id, label: t(`analytics.course.tabs.${id}`) }))}
        value={tab}
        onChange={setTab}
      />

      {tab === "ratings" && <CourseRatingsPanel courseId={courseId} />}
      {tab === "progress" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard
            title={t("analytics.course.funnel")}
            subtitle={t("analytics.course.funnelHint")}
            table={
              <DataTable
                head={[t("analytics.course.item"), t("analytics.course.started"), t("analytics.course.completed")]}
                rows={a.funnel.map((f) => [f.title, number(f.started), number(f.completed)])}
              />
            }
          >
            <BarList
              rows={a.funnel.map((f) => ({
                label: f.title,
                value: f.completed,
                detail: t("analytics.course.funnelDetail", {
                  completed: number(f.completed),
                  started: number(f.started),
                }),
              }))}
              max={Math.max(1, a.learners)}
              format={(v) => number(v)}
            />
          </ChartCard>
          <ChartCard
            title={t("analytics.course.topics")}
            subtitle={
              a.skillEstimates === "shown"
                ? `${t("analytics.course.topicsHint")} ${t("analytics.course.withheldNote")}`
                : t(a.skillEstimates === "off" ? "analytics.course.skillsOff" : "analytics.course.skillsUnconfirmed")
            }
            table={
              <DataTable
                head={[
                  t("analytics.course.topic"),
                  t("analytics.course.learners"),
                  t("analytics.course.average"),
                  t("analytics.course.mastered"),
                ]}
                rows={a.skills.map((s) => [
                  s.name,
                  number(s.learners),
                  s.learners ? pct(s.averageMastery) : "—",
                  s.learners ? pct(s.masteredShare) : "—",
                ])}
              />
            }
          >
            <BarList
              rows={a.skills.map((s) => ({
                label: s.name,
                value: s.averageMastery,
                detail: t("analytics.course.topicsDetail", { share: pct(s.masteredShare), count: s.learners }),
              }))}
              max={1}
              format={pct}
            />
          </ChartCard>
          {a.branches.length > 0 && <BranchAnalyticsCard branches={a.branches} learners={a.learners} />}
        </div>
      )}

      {tab === "videos" &&
        (a.videos.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-500">{t("analytics.course.noVideos")}</p>
          </Card>
        ) : (
          a.videos.map((v) => (
            <ChartCard
              key={v.learningObjectId}
              title={t("analytics.course.retention", { title: v.title })}
              subtitle={t("analytics.course.retentionHint", { count: v.viewers })}
              table={
                <DataTable
                  head={[t("analytics.course.from"), t("analytics.course.viewers")]}
                  rows={v.buckets.map((b) => [mmss(b.startMs), number(b.viewers)])}
                />
              }
            >
              <AreaChart
                points={v.buckets.map((b) => ({ x: b.startMs, y: b.viewers }))}
                xFormat={mmss}
                yLabel={t("analytics.course.viewers")}
              />
            </ChartCard>
          ))
        ))}

      {tab === "questions" && (
        <Card className="min-w-0">
          <h2 className="font-medium">{t("analytics.course.hardest")}</h2>
          <p className="mb-3 text-sm text-slate-500">{t("analytics.course.hardestHint")}</p>
          {a.items.length ? (
            <DataTable
              head={[t("analytics.course.question"), t("analytics.course.attempts"), t("analytics.course.correct")]}
              rows={a.items.slice(0, 10).map((i) => [i.prompt, number(i.attempts), pct(i.correctRate)])}
            />
          ) : (
            <p className="text-sm text-slate-500">{t("analytics.course.noAnswers")}</p>
          )}
        </Card>
      )}

      {tab === "learners" && (
        <Card>
          <h2 className="font-medium">{t("analytics.course.atRisk")}</h2>
          <p className="mb-3 text-sm text-slate-500">{t("analytics.course.atRiskHint")}</p>
          {a.atRisk.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {a.atRisk.map((l) => (
                <li key={l.userId} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{l.name}</span>
                    <span className="ml-2 text-slate-500">
                      {t("analytics.course.done", { percent: pct(l.progress) })}
                    </span>
                    {l.factors.length > 0 && (
                      <span className="block text-xs text-slate-500">{reasons(l).join(" · ")}</span>
                    )}
                  </span>
                  <Likelihood p={l.completionProbability} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">{t("analytics.course.noRisk")}</p>
          )}
        </Card>
      )}
    </div>
  );
}
