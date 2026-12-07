"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { CourseSummary, OrgOverview } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { BarList, ChartCard, DataTable, StatTile, usePct } from "@/components/charts";
import { Card, ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Stars } from "@/components/rating";
import { useErrorText } from "@/lib/use-error-text";

export default function AnalyticsPage() {
  // Opened from the administration (/admin/analytics), a course's figures stay there.
  const base = usePathname().startsWith("/admin/") ? "/admin/analytics" : "/analytics";
  const { session } = useAuth();
  const { t, maybe, number } = useI18n();
  const errorText = useErrorText();
  const pct = usePct();
  const [overview, setOverview] = useState<OrgOverview | null>(null);
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const admin = can(session?.user, "manageOrg");

  useEffect(() => {
    if (!session) return;
    api
      .listCourses(session.token)
      .then((r) => setCourses(r.courses))
      .catch((e) => setError(errorText(e)));
    if (admin)
      api
        .overview(session.token)
        .then((r) => setOverview(r.overview))
        .catch((e) => setError(errorText(e)));
  }, [session, admin, errorText]);

  if (!session) return null;
  const eur = (x: number) => number(x, { style: "currency", currency: "EUR", maximumFractionDigits: x < 10 ? 2 : 0 });
  const featureName = (f: string) => maybe(`analytics.overview.features.${f}`) ?? f.replace(/_/g, " ");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("analytics.overview.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("analytics.overview.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {overview && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label={t("analytics.overview.learners")}
              value={overview.learners}
              note={t("analytics.overview.learnersNote", { count: overview.activeLearners7d })}
            />
            <StatTile
              label={t("analytics.overview.completed")}
              value={overview.completions30d}
              note={t("analytics.overview.last30")}
            />
            <StatTile label={t("analytics.overview.courses")} value={overview.courses} />
            <StatTile
              label={t("analytics.overview.aiSpend")}
              value={eur(overview.ai.estimatedCost30d)}
              note={t("analytics.overview.aiSpendNote", { count: overview.ai.requests30d })}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <ChartCard
              title={t("analytics.overview.byFeature")}
              subtitle={t("analytics.overview.byFeatureHint")}
              table={
                <DataTable
                  head={[
                    t("analytics.overview.feature"),
                    t("analytics.overview.requests"),
                    t("analytics.overview.cost"),
                  ]}
                  rows={overview.ai.byFeature.map((f) => [
                    featureName(f.feature),
                    number(f.requests),
                    eur(f.estimatedCost),
                  ])}
                />
              }
            >
              <BarList
                rows={overview.ai.byFeature.map((f) => ({
                  label: featureName(f.feature),
                  value: f.estimatedCost,
                  detail: t("analytics.overview.requestsCount", { count: f.requests }),
                }))}
                format={eur}
              />
            </ChartCard>
            <Card className="min-w-0 space-y-3">
              <h2 className="font-medium">{t("analytics.overview.quality")}</h2>
              <dl className="space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">
                    {t("analytics.overview.grounded")}
                    <span className="block text-xs">{t("analytics.overview.groundedHint")}</span>
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {overview.ai.groundedRate === null
                      ? t("analytics.overview.noValue")
                      : pct(overview.ai.groundedRate)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">
                    {t("analytics.overview.helpful")}
                    <span className="block text-xs">{t("analytics.overview.helpfulHint")}</span>
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {overview.ai.helpfulRate === null ? t("analytics.overview.noValue") : pct(overview.ai.helpfulRate)}
                  </dd>
                </div>
              </dl>
            </Card>
          </div>
        </>
      )}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
          {t("analytics.overview.courseList")}
        </h2>
        {courses === null ? (
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : (
          <Card>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {courses.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`${base}/${c.id}`}
                    className="-mx-2 flex justify-between gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span className="min-w-0 break-words">{c.title}</span>
                    <span className="flex shrink-0 items-center gap-3 text-slate-500">
                      <Stars average={c.ratingAverage} count={c.ratingCount} />
                      {maybe(`common.status.${c.status}`) ?? c.status}
                    </span>
                  </Link>
                </li>
              ))}
              {courses.length === 0 && (
                <li className="py-2.5 text-sm text-slate-500">{t("analytics.overview.empty")}</li>
              )}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
