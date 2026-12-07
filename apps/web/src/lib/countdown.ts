import { addMonthsToDay, dayIn, fromZonedInput, toZonedInput } from "./time-zone";

export type CountdownUnit = "years" | "months" | "days" | "hours" | "minutes" | "seconds";
export type Countdown = [{ unit: CountdownUnit; value: number }, { unit: CountdownUnit; value: number }];

/** `d` moved by whole calendar months in `zone`, staying in the target month (31 Jan + 1 → 28/29 Feb). */
function addMonths(d: Date, months: number, zone: string): Date {
  const wall = toZonedInput(d, zone);
  const moved = fromZonedInput(`${addMonthsToDay(wall.slice(0, 10), months)}${wall.slice(10)}`, zone);
  // The wall clock has minutes only: the seconds and milliseconds come back as they were.
  return new Date(new Date(moved ?? d).getTime() + (d.getTime() % 60_000));
}

/** Whole calendar months from `from` to `to` by their days in `zone`, before checking the time of day. */
const monthsBetween = (from: Date, to: Date, zone: string) => {
  const [a, b] = [dayIn(zone, from), dayIn(zone, to)];
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
};

/**
 * The time left until `at` in its two largest units: minutes and seconds within the hour, hours
 * and minutes within the day, then days and hours, months and days, years and months (calendar
 * months in the viewer's `zone`, ADR 0535 addendum Z6). Null once it is reached.
 */
export function timeUntil(at: Date, now: Date, zone: string): Countdown | null {
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  if (s < 3600)
    return [
      { unit: "minutes", value: Math.floor(s / 60) },
      { unit: "seconds", value: s % 60 },
    ];
  if (s < 86_400)
    return [
      { unit: "hours", value: Math.floor(s / 3600) },
      { unit: "minutes", value: Math.floor((s % 3600) / 60) },
    ];
  let months = monthsBetween(now, at, zone);
  if (addMonths(now, months, zone) > at) months--;
  if (months < 1)
    return [
      { unit: "days", value: Math.floor(s / 86_400) },
      { unit: "hours", value: Math.floor((s % 86_400) / 3600) },
    ];
  if (months < 12) {
    const days = Math.floor((at.getTime() - addMonths(now, months, zone).getTime()) / 86_400_000);
    return [
      { unit: "months", value: months },
      { unit: "days", value: days },
    ];
  }
  return [
    { unit: "years", value: Math.floor(months / 12) },
    { unit: "months", value: months % 12 },
  ];
}
