"use client";

import { useI18n, type I18n } from "@/lib/i18n";
import { offsetMinutes, zonePlace } from "@/lib/time-zone";

type Formatters = Pick<I18n, "t" | "formatIn" | "dateTime" | "zone">;

/**
 * Another person's deadline (ADR 0535 addendum Z6): its day in their zone, where it falls for them, and where their
 * clock differs from the viewer's at that moment, when that is for the viewer ("24:00 in Tokyo = 16:00 for you").
 * A deadline given as a date is held as the last millisecond before 24:00 (ADR 0535 W2): it reads as 24:00.
 */
export function dueParts(i18n: Formatters, at: string, zone: string): { day: string; note: string | null } {
  const moment = new Date(at);
  if (Number.isNaN(moment.getTime())) return { day: "", note: null };
  const day = i18n.formatIn(moment, zone, { dateStyle: "medium" });
  if (offsetMinutes(zone, moment) === offsetMinutes(i18n.zone, moment)) return { day, note: null };
  const next = new Date(moment.getTime() + 1);
  const midnight = i18n.formatIn(next, zone, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const atMidnight = midnight === "00:00:00";
  const theirs = atMidnight ? "24:00" : i18n.formatIn(moment, zone, { timeStyle: "short" });
  const yours = i18n.dateTime(atMidnight ? next : moment);
  return { day, note: i18n.t("common.deadlineElsewhere", { theirs, place: zonePlace(zone), yours }) };
}

/** Another person's deadline, as `dueParts` words it. */
export function PersonDue({ at, zone }: { at: string; zone: string }) {
  const i18n = useI18n();
  const { day, note } = dueParts(i18n, at, zone);
  if (!note) return <>{day}</>;
  return (
    <>
      {day} <span className="text-xs text-slate-500">({note})</span>
    </>
  );
}

/** A person's days in their own zone (ADR 0535 W2, addendum Z6), as their deadlines count there; "—" without one. */
export function usePersonDay(): (value: string | null, zone: string) => string {
  const { formatIn } = useI18n();
  return (value, zone) => (value ? formatIn(value, zone, { dateStyle: "medium" }) : "—");
}
