/*
 * Times in the scenario's time zone (ADR 0549): stored as UTC, entered and shown in the zone the
 * scenario names (Europe/Berlin unless it says otherwise).
 */

const parts = (zone, date) => {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  });
  return Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
};

/** Minutes the zone is ahead of UTC at that moment. */
export function zoneOffset(zone, date) {
  const p = parts(zone, date);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** "2026-12-03" and "09:30" in the zone → the moment, as ISO in UTC. */
export function localToUtc(day, time, zone) {
  const guess = Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}Z`);
  if (Number.isNaN(guess)) throw new Error(`not a date and time: ${day} ${time}`);
  let at = guess - zoneOffset(zone, new Date(guess)) * 60_000;
  // Around a change to or from summer time the first guess may be an hour off.
  const again = guess - zoneOffset(zone, new Date(at)) * 60_000;
  if (again !== at) at = again;
  return new Date(at).toISOString();
}

/** The calendar day in the zone, `days` after the moment: "2026-12-03". */
export function localDay(zone, date, days = 0) {
  const p = parts(zone, new Date(date.getTime() + days * 86_400_000));
  return `${p.year}-${p.month}-${p.day}`;
}

/** The moment shown in the zone: day, time and weekday. */
export function localParts(zone, iso) {
  const p = parts(zone, new Date(iso));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday };
}

/**
 * A time the assistant or a form gives: ISO with a zone ("2026-12-03T09:00:00+01:00", "…Z") as it is,
 * or a local "2026-12-03 09:00" / "2026-12-03T09:00" in the scenario's zone.
 */
export function parseTime(value, zone) {
  const text = String(value ?? "").trim();
  if (/(?:Z|[+-]\d\d:?\d\d)$/i.test(text)) {
    const at = Date.parse(text);
    if (Number.isNaN(at)) throw new Error(`not a date and time: ${text}`);
    return new Date(at).toISOString();
  }
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(text);
  if (!m) throw new Error(`not a date and time: ${text} (expected 2026-12-03 09:00)`);
  return localToUtc(m[1], m[2], zone);
}
