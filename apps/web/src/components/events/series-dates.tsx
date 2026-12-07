"use client";

import type { PublicLiveEventDetail } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { useI18n } from "@/lib/i18n";

/**
 * The dates of a session series on its public page: a short list as it is, more than three folded
 * to one line with their number (no waterfall pages). One registration covers them all.
 */
export function SeriesDates({ event }: { event: PublicLiveEventDetail }) {
  const { t, dateTime } = useI18n();
  const dates = event.seriesDates;
  if (dates.length <= 1) return null;
  const title = t("catalog.events.seriesDates", { count: dates.length });
  const first = dates[0]?.scheduledStart;
  const last = dates[dates.length - 1]?.scheduledStart;
  const list = (
    <ol className="list-decimal space-y-0.5 pl-5 text-slate-600">
      {dates.map((d) => (
        <li
          key={d.id}
          className={d.id === event.id ? "font-medium text-slate-900" : d.status === "ended" ? "line-through" : ""}
        >
          {dateTime(d.scheduledStart)}
        </li>
      ))}
    </ol>
  );
  return (
    <div className="space-y-1 text-sm" data-testid="series-dates">
      {dates.length > 3 ? (
        <Fold title={title} meta={first && last ? `${dateTime(first)} – ${dateTime(last)}` : undefined}>
          {list}
        </Fold>
      ) : (
        <>
          <p className="font-medium">{title}</p>
          {list}
        </>
      )}
      <p className="text-xs text-slate-500">{t("catalog.events.seriesOneRegistration")}</p>
    </div>
  );
}
