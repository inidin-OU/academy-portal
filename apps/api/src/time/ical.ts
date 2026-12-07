/**
 * A zone in an iCalendar file (RFC 5545, VTIMEZONE): wall-clock events with `TZID=<zone>` need it, so that a calendar
 * without the IANA database still places them right (ADR 0535, W8). The changes of time are read from Intl, as the
 * rest of the time module does: each one in the years ahead becomes a STANDARD or DAYLIGHT part; a zone without
 * changes gets one STANDARD part.
 */

const HOUR = 3_600_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** How far `zone` is ahead of UTC at `t`, in minutes. */
function offsetMinutes(zone: string, t: number): number {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formats.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  const wall = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0);
  return Math.round((wall - Math.floor(t / 60_000) * 60_000) / 60_000);
}

const pad = (n: number) => String(n).padStart(2, "0");
const offsetText = (m: number) => `${m < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(m) / 60))}${pad(Math.abs(m) % 60)}`;
/** A wall-clock time as iCalendar writes it: the UTC fields of an instant shifted by `offset` minutes. */
const wallText = (t: number, offset: number) => {
  const d = new Date(t + offset * 60_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
};

/** The instants `zone` changes its offset between `from` and `to`, to the minute. */
function changes(zone: string, from: number, to: number): { at: number; before: number; after: number }[] {
  const out = [];
  let prev = offsetMinutes(zone, from);
  for (let t = from + 6 * HOUR; t <= to; t += 6 * HOUR) {
    const now = offsetMinutes(zone, t);
    if (now === prev) continue;
    let lo = t - 6 * HOUR;
    let hi = t;
    while (hi - lo > 60_000) {
      const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
      if (offsetMinutes(zone, mid) === prev) lo = mid;
      else hi = mid;
    }
    out.push({ at: hi, before: prev, after: now });
    prev = now;
  }
  return out;
}

/** The VTIMEZONE of `zone` for the years from `at` on (ten by default), as iCalendar lines. */
export function vtimezone(zone: string, at: Date, years = 10): string[] {
  const from = at.getTime();
  const found = changes(zone, from, from + years * 366 * 24 * HOUR);
  const parts = found.length
    ? found.map((c) => [
        `BEGIN:${c.after > c.before ? "DAYLIGHT" : "STANDARD"}`,
        `DTSTART:${wallText(c.at, c.before)}`,
        `TZOFFSETFROM:${offsetText(c.before)}`,
        `TZOFFSETTO:${offsetText(c.after)}`,
        `END:${c.after > c.before ? "DAYLIGHT" : "STANDARD"}`,
      ])
    : [
        [
          "BEGIN:STANDARD",
          "DTSTART:19700101T000000",
          `TZOFFSETFROM:${offsetText(offsetMinutes(zone, from))}`,
          `TZOFFSETTO:${offsetText(offsetMinutes(zone, from))}`,
          "END:STANDARD",
        ],
      ];
  // The offset in force now, from a moment before the first change: events from today on fall after it.
  const first = found[0];
  const kind = first && first.after > first.before ? "STANDARD" : "DAYLIGHT";
  const opening = first
    ? [
        `BEGIN:${kind}`,
        `DTSTART:${wallText(from - 24 * HOUR, first.before)}`,
        `TZOFFSETFROM:${offsetText(first.before)}`,
        `TZOFFSETTO:${offsetText(first.before)}`,
        `END:${kind}`,
      ]
    : [];
  return ["BEGIN:VTIMEZONE", `TZID:${zone}`, ...opening, ...parts.flat(), "END:VTIMEZONE"];
}
