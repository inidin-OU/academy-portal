"use client";

import { Stats } from "@/components/kit-views";
import { useI18n } from "@/lib/i18n";

/** The course page's key numbers in one row: lessons, length, progress and rating. */
export function CourseStats({
  lessons,
  seconds,
  percent,
  rating,
}: {
  lessons: number;
  seconds: number;
  percent: number | null;
  rating: { average: number | null; count: number };
}) {
  const { t, number } = useI18n();
  const none = "–";
  return (
    <div data-testid="course-stats" className="[&_dl]:lg:grid-cols-4">
      <Stats
        items={[
          { label: t("course.stats.lessons"), value: number(lessons) },
          {
            label: t("course.stats.length"),
            value: seconds > 0 ? t("common.minutes", { count: Math.max(1, Math.round(seconds / 60)) }) : none,
          },
          { label: t("course.stats.progress"), value: percent === null ? none : `${number(percent)} %` },
          {
            label: t("course.stats.rating"),
            value:
              rating.average === null || !rating.count
                ? none
                : `${number(rating.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★ (${number(rating.count)})`,
          },
        ]}
      />
    </div>
  );
}
