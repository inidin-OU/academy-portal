/**
 * iCalendar (RFC 5545) for the academy's appointments (ADR 0091): live sessions and mentoring
 * bookings. Mails carry an invitation (METHOD:REQUEST) with a stable UID and a rising SEQUENCE,
 * so Outlook, Gmail and Apple Calendar update or remove the entry they already have; the personal
 * feed is a plain published calendar.
 */
export interface CalendarEvent {
  /** Stable across changes: `<session or booking id>@academy`. */
  uid: string;
  title: string;
  description: string;
  start: Date;
  end: Date;
  location?: string | null;
  url: string;
  cancelled?: boolean;
}

export type CalendarMethod = "PUBLISH" | "REQUEST" | "CANCEL";

/**
 * Rises with every file the academy sends, so the newest invitation wins in people's calendars.
 * Seconds since 2026 fit the 32-bit field calendars keep for it for decades.
 */
export const sequenceNow = (now = Date.now()) => Math.max(1, Math.floor((now - Date.UTC(2026, 0, 1)) / 1000));

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const param = (t: string) => `"${t.replace(/["\r\n]/g, "")}"`;

/** Lines longer than 75 octets are folded (RFC 5545 §3.1), never inside a UTF-8 character. */
export function fold(line: string): string {
  if (Buffer.byteLength(line) <= 75) return line;
  const parts: string[] = [];
  let part = "";
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = "";
      size = 0;
    }
    part += ch;
    size += n;
  }
  parts.push(part);
  return parts.join("\r\n ");
}

/** The address in "Name <address>" or a bare address. */
export const addressOf = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim();

export function calendarIcs(
  events: CalendarEvent[],
  opts: {
    method: CalendarMethod;
    /** Invitations name the academy as organiser and the person as attendee; calendars need both to update an entry. */
    organizer?: { email: string; name: string };
    attendee?: { email: string; name: string };
    /** The feed's name in calendar apps. */
    name?: string;
    sequence?: number;
  },
): string {
  const now = stamp(new Date());
  const sequence = opts.sequence ?? sequenceNow();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Academy//Appointments//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${opts.method}`,
  ];
  if (opts.name)
    lines.push(`X-WR-CALNAME:${esc(opts.name)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  for (const e of events) {
    const cancelled = opts.method === "CANCEL" || e.cancelled;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(e.end)}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      `DESCRIPTION:${esc(`${e.description ? `${e.description}\n\n` : ""}${e.url}`)}`,
      `URL:${e.url}`,
      `SEQUENCE:${sequence}`,
      `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
      "TRANSP:OPAQUE",
      ...(opts.organizer ? [`ORGANIZER;CN=${param(opts.organizer.name)}:mailto:${opts.organizer.email}`] : []),
      ...(opts.attendee
        ? [
            `ATTENDEE;CN=${param(opts.attendee.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=${cancelled ? "DECLINED" : "ACCEPTED"};RSVP=FALSE:mailto:${opts.attendee.email}`,
          ]
        : []),
      ...(!cancelled && opts.method !== "PUBLISH"
        ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, "TRIGGER:-PT15M", "END:VALARM"]
        : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  return lines.map(fold).join("\r\n");
}

/** A mail attachment with the invitation, or the cancellation. */
export function invitation(
  events: CalendarEvent[],
  method: "REQUEST" | "CANCEL",
  organizer: { email: string; name: string },
  attendee: { email: string; name: string },
) {
  return {
    filename: "termin.ics",
    content: calendarIcs(events, { method, organizer, attendee }),
    contentType: `text/calendar; charset=utf-8; method=${method}`,
  };
}
