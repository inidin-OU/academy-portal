"use client";

import type { CourseBranchAnalytics } from "@academy/contracts";
import { BarList, ChartCard, DataTable } from "@/components/charts";
import { useI18n } from "@/lib/i18n";

/** Deep dives and choices of a course (ADR 0559): per way, how many learners started, finished and chose it. */
export function BranchAnalyticsCard({ branches, learners }: { branches: CourseBranchAnalytics[]; learners: number }) {
  const { t, number } = useI18n();
  const ways = branches.flatMap((p) =>
    p.ways.map((w) => ({
      ...w,
      choice: p.kind === "choice",
      label:
        p.kind === "choice"
          ? t("analytics.course.choiceWay", { point: p.title, title: w.title })
          : t("analytics.course.deepDiveWay", { title: w.title }),
    })),
  );
  return (
    <ChartCard
      title={t("analytics.course.branches")}
      subtitle={t("analytics.course.branchesHint")}
      table={
        <DataTable
          head={[
            t("analytics.course.way"),
            t("analytics.course.started"),
            t("analytics.course.completed"),
            t("analytics.course.chosen"),
          ]}
          rows={ways.map((w) => [
            w.linked ? `${w.label} · ${t("analytics.course.linkedWay")}` : w.label,
            number(w.started),
            number(w.finished),
            w.choice ? number(w.chosen) : "—",
          ])}
        />
      }
    >
      <BarList
        rows={ways.map((w) => ({
          label: w.label,
          value: w.finished,
          detail: t("analytics.course.funnelDetail", { completed: number(w.finished), started: number(w.started) }),
        }))}
        max={Math.max(1, learners)}
        format={(v) => number(v)}
      />
    </ChartCard>
  );
}
