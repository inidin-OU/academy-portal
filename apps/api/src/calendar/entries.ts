import type { Booking } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import type { CalendarEvent } from "./ics.js";

/** A live session as a calendar entry; the UID is the one its mails always had. */
export function liveEvent(
  s: {
    id: string;
    title: string;
    description: string;
    scheduledStart: Date;
    durationMinutes: number;
    location?: string | null;
  },
  webUrl: string,
  cancelled = false,
): CalendarEvent {
  return {
    uid: `${s.id}@academy`,
    title: s.title,
    description: s.description,
    start: s.scheduledStart,
    end: new Date(s.scheduledStart.getTime() + s.durationMinutes * 60_000),
    location: s.location ?? null,
    url: `${webUrl}/live/${s.id}`,
    cancelled,
  };
}

/** A mentoring booking as a calendar entry, the same for mentor and mentee. */
export function bookingEvent(
  b: Pick<
    Booking,
    "id" | "mentor" | "learner" | "topic" | "startsAt" | "endsAt" | "status" | "liveSessionId" | "workspaceId"
  >,
  webUrl: string,
): CalendarEvent {
  return {
    uid: `${b.id}@academy`,
    title: `Mentoring: ${b.learner.name} · ${b.mentor.name}`,
    description: `${b.topic}\n\n${webUrl}/mentoring/${b.workspaceId}`,
    start: new Date(b.startsAt),
    end: new Date(b.endsAt),
    url: `${webUrl}/live/${b.liveSessionId}`,
    cancelled: b.status === "cancelled",
  };
}

/**
 * Everything on a person's calendar, for their feed: live sessions they registered for, host or
 * present, and their mentoring appointments, from a week back on. Runs as the person, so private
 * rows show only when they belong to them.
 */
export async function personEvents(tx: Tx, userId: string, webUrl: string): Promise<CalendarEvent[]> {
  const live = await tx<
    {
      id: string;
      title: string;
      description: string;
      scheduledStart: Date;
      durationMinutes: number;
      location: string | null;
    }[]
  >`
    select s.id, s.title, s.description, s.scheduled_start, s.duration_minutes, s.location
    from live_sessions s
    where s.status in ('scheduled', 'live') and s.mentoring_workspace_id is null
      and s.scheduled_start + make_interval(mins => s.duration_minutes) > now() - interval '7 days'
      and (s.host_id = ${userId}
        or exists (select 1 from live_registrations r where r.session_id = s.id and r.user_id = ${userId} and r.status = 'active')
        or exists (select 1 from live_session_presenters p where p.session_id = s.id and p.user_id = ${userId}))
    order by s.scheduled_start limit 500`;
  const mentoring = await tx<
    {
      id: string;
      topic: string;
      startsAt: Date;
      endsAt: Date;
      liveSessionId: string;
      workspaceId: string;
      mentorName: string;
      learnerName: string;
    }[]
  >`
    select b.id, b.topic, lower(sl.during) as starts_at, upper(sl.during) as ends_at, b.live_session_id, b.workspace_id,
      m.name as mentor_name, l.name as learner_name
    from bookings b join mentor_slots sl on sl.id = b.slot_id
    join users m on m.id = b.mentor_id join users l on l.id = b.learner_id
    where b.status = 'booked' and (b.mentor_id = ${userId} or b.learner_id = ${userId}) and upper(sl.during) > now() - interval '7 days'
    order by lower(sl.during) limit 500`;
  return [
    ...live.map((s) => liveEvent(s, webUrl)),
    ...mentoring.map((b) =>
      bookingEvent(
        {
          ...b,
          mentor: { id: "", name: b.mentorName },
          learner: { id: "", name: b.learnerName },
          startsAt: b.startsAt.toISOString(),
          endsAt: b.endsAt.toISOString(),
          status: "booked",
        },
        webUrl,
      ),
    ),
  ].sort((a, b) => a.start.getTime() - b.start.getTime());
}
