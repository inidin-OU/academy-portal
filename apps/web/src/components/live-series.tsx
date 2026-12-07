"use client";

import { useI18n } from "@/lib/i18n";
import { addDaysToDay, fromZonedInput } from "@/lib/time-zone";
import { Field, Input, Select } from "./ui";

export type Repeat = "once" | "days" | "weekly";

export interface SeriesValue {
  repeat: Repeat;
  /** More days (yyyy-mm-dd), at the first date's time. */
  days: string[];
  everyWeeks: number;
  count: number;
}

export const emptySeries = (): SeriesValue => ({ repeat: "once", days: [], everyWeeks: 1, count: 4 });

const MAX_DATES = 52;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every start of the series (in date order, each once), from the first date ("yyyy-mm-ddThh:mm"), read as the wall
 * clock of `zone`, the viewer's (ADR 0535 addendum Z6). Each date keeps that wall time: a weekly 18:00 stays 18:00
 * over a change of time, so the instants move by the hour then.
 */
export function seriesStarts(first: string, v: SeriesValue, zone: string): string[] {
  const start = fromZonedInput(first, zone);
  if (!start) return [];
  if (v.repeat === "once") return [start];
  const [firstDay, time] = [first.slice(0, 10), first.slice(10, 16)];
  const days =
    v.repeat === "weekly"
      ? Array.from({ length: Math.min(v.count, MAX_DATES) }, (_, i) => addDaysToDay(firstDay, i * 7 * v.everyWeeks))
      : [firstDay, ...v.days.filter((day) => DAY.test(day))];
  const instants = days.map((day) => fromZonedInput(`${day}${time}`, zone)).filter((t): t is string => !!t);
  return [...new Set(instants)].sort().slice(0, MAX_DATES);
}

/** Planning a series: one date, several days, or every N weeks on the first date's weekday. */
export function SeriesFields({
  start,
  value,
  onChange,
}: {
  start: string;
  value: SeriesValue;
  onChange: (v: SeriesValue) => void;
}) {
  const { t, dateTime, zone } = useI18n();
  const set = (patch: Partial<SeriesValue>) => onChange({ ...value, ...patch });
  // The day after the last one listed, or after the first date's day.
  const nextDay = () => addDaysToDay(value.days.at(-1) ?? start.slice(0, 10), 1);
  const starts = seriesStarts(start, value, zone);
  return (
    <div className="space-y-3">
      <Field label={t("live.series.repeat")}>
        <Select
          value={value.repeat}
          onChange={(e) =>
            set({
              repeat: e.target.value as Repeat,
              days: e.target.value === "days" && !value.days.length ? [nextDay()] : value.days,
            })
          }
        >
          {(["once", "days", "weekly"] as const).map((r) => (
            <option key={r} value={r}>
              {t(`live.series.repeats.${r}`)}
            </option>
          ))}
        </Select>
      </Field>
      {value.repeat === "days" && (
        <div className="space-y-2">
          {value.days.map((day, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                type="date"
                value={day}
                onChange={(e) => set({ days: value.days.map((d, j) => (j === i ? e.target.value : d)) })}
                aria-label={t("live.series.day", { number: i + 2 })}
              />
              <button
                type="button"
                onClick={() => set({ days: value.days.filter((_, j) => j !== i) })}
                aria-label={t("live.series.removeDay", { number: i + 2 })}
                className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => set({ days: [...value.days, nextDay()] })}
            className="text-sm font-medium text-teal-700 hover:underline"
          >
            ＋ {t("live.series.addDay")}
          </button>
        </div>
      )}
      {value.repeat === "weekly" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("live.series.every")}>
            <Select value={value.everyWeeks} onChange={(e) => set({ everyWeeks: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {t("live.series.weeks", { count: n })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("live.series.count")}>
            <Input
              type="number"
              min={2}
              max={MAX_DATES}
              value={value.count}
              onChange={(e) => set({ count: Math.max(2, Math.min(MAX_DATES, Number(e.target.value) || 2)) })}
            />
          </Field>
        </div>
      )}
      {value.repeat !== "once" && starts.length > 1 && (
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p className="mb-1 font-medium">{t("live.series.dates", { count: starts.length })}</p>
          <ol className="list-decimal space-y-0.5 pl-4">
            {starts.map((s) => (
              <li key={s}>{dateTime(s)}</li>
            ))}
          </ol>
          <p className="mt-2">{t("live.series.oneRegistration")}</p>
        </div>
      )}
    </div>
  );
}
