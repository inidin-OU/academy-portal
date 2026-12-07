/**
 * Time zones in the web app (ADR 0535): the list a person chooses from, how far two zones are apart now, and the
 * viewer's zone that every date and time is shown in (addendum Z6): the zone they chose, else their device's.
 * Only Intl, no library. Calendar days (`YYYY-MM-DD`) are civil dates: shown as that day everywhere.
 *
 * The admin console keeps this file as an exact copy (its copies.json, checked by its scripts/copy-check.mjs in every
 * lint); after a change here, take it over there with `node scripts/copy-check.mjs --from <portal checkout>`.
 */

/** Every IANA zone the browser knows, by name; the browser's own first. */
export function zoneOptions(device: string | null): string[] {
  let all: string[] = [];
  try {
    all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    all = [];
  }
  const names = all.filter((z) => z === "UTC" || (z.includes("/") && !z.startsWith("Etc/")));
  if (device && !names.includes(device)) names.unshift(device);
  return names;
}

/** How far `zone` is ahead of UTC at `at`, in minutes. */
export function offsetMinutes(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wall = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((wall - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/**
 * How many hours earlier a day or month begins in `to` than in `from` at `at`: positive when `to` is ahead
 * (its midnight comes first), negative when it is behind, in hours with halves and quarters.
 */
export function hoursEarlier(from: string, to: string, at: Date): number {
  return (offsetMinutes(to, at) - offsetMinutes(from, at)) / 60;
}

/** Whether this browser knows `zone` (an older one may not know every IANA name). */
export function isZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The device's zone, as the browser reports it; UTC when it reports none. */
export function browserZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isZone(zone) ? zone : "UTC";
  } catch {
    return "UTC";
  }
}

/** The zone a viewer sees times in: the one they chose, else the device's (ADR 0535: chosen, then the device). */
export const viewerZone = (chosen: string | null | undefined): string => (isZone(chosen) ? chosen : browserZone());

interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function wallOf(at: Date, zone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour"), minute: n("minute") };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const dayKey = (w: Pick<Wall, "year" | "month" | "day">) => `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`;

/** The calendar day (`YYYY-MM-DD`) it is at `at` in `zone`. */
export const dayIn = (zone: string, at: Date = new Date()): string => dayKey(wallOf(at, zone));

/** A calendar day `days` later (earlier when negative); no zone, a civil date. */
export function addDaysToDay(day: string, days: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return dayKey({ year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() });
}

/** A calendar day `months` later, on the same day or the month's last (31 January + 1 = 28 or 29 February). */
export function addMonthsToDay(day: string, months: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return dayKey({ year: first.getUTCFullYear(), month: first.getUTCMonth() + 1, day: Math.min(d, last) });
}

/** A calendar day as an instant to format with `timeZone: "UTC"`: noon, so no zone moves it to another day. */
export const civilNoon = (day: string): Date => new Date(`${day.slice(0, 10)}T12:00:00Z`);

/** The value of a `datetime-local` input (`YYYY-MM-DDTHH:mm`) for an instant, as the wall clock in `zone`. */
export function toZonedInput(value: string | Date | null | undefined, zone: string): string {
  if (!value) return "";
  const at = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(at.getTime())) return "";
  const w = wallOf(at, zone);
  return `${dayKey(w)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/**
 * The instant a `datetime-local` value (`YYYY-MM-DDTHH:mm`) means as the wall clock in `zone`, ISO; null when empty
 * or no date. Twice the same time (the hour the clocks go back): the first. A time that doesn't exist (the hour the
 * clocks go forward): moved on by the gap, as browsers do (02:30 becomes 03:30 in Paris).
 */
export function fromZonedInput(value: string, zone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const before = offsetMinutes(zone, new Date(wall - 86_400_000));
  const after = offsetMinutes(zone, new Date(wall + 86_400_000));
  const fits = [before, after]
    .map((offset) => wall - offset * 60_000)
    .filter((t) => toZonedInput(new Date(t), zone) === value.slice(0, 16))
    .sort((a, b) => a - b);
  return new Date(fits[0] ?? wall - before * 60_000).toISOString();
}

/** A zone's IANA name to show in a text ("America/Los Angeles"): underscores read as markup in rich text. */
export const zoneName = (zone: string): string => zone.replaceAll("_", " ");

/** A zone as people read it: the place of its IANA name ("America/New_York" → "New York"); UTC stays UTC. */
export const zonePlace = (zone: string): string => (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
