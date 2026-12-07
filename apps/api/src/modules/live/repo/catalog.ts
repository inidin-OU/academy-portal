/** The public catalog of live sessions: upcoming events and the places still free in them. */
import type { PublicLiveEvent } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { placesTakenMany } from "./places.js";
import { SESSION_SELECT, seriesOf, type SessionRow } from "./sessions.js";

/** A session as the public catalog shows it. */
export function toPublicEvent(s: SessionRow): PublicLiveEvent {
  return {
    waitlistEnabled: s.waitlistEnabled,
    kind: s.kind,
    location: s.location,
    id: s.id,
    title: s.title,
    description: s.description,
    scheduledStart: s.scheduledStart.toISOString(),
    durationMinutes: s.durationMinutes,
    status: s.status,
    hostName: s.hostName,
    courseTitle: s.courseTitle,
    seatsLeft: s.capacity === null ? null : Math.max(0, s.capacity - s.registrations),
    inviteOnly: s.visibility !== "public",
    priceCents: s.priceCents,
    currency: s.currency,
    recordedAutomatically: s.recordingMode === "auto",
    replay: s.status === "ended" && s.recordingVideoAssetId !== null,
    series: seriesOf(s),
  };
}

/** Upcoming public sessions (not ended, not over by their planned end). */
export async function publicEvents(tx: Tx): Promise<SessionRow[]> {
  return tx<SessionRow[]>`
    ${SESSION_SELECT(tx)}
    where s.visibility = 'public' and s.status in ('scheduled', 'live') and s.invitees is null
      and s.scheduled_start + make_interval(mins => s.duration_minutes) > now()
      -- A series is listed once, by its next date.
      and (s.series_id is null or not exists (
        select 1 from live_sessions e
        where e.series_id = s.series_id and e.status in ('scheduled', 'live') and e.scheduled_start < s.scheduled_start
          and e.scheduled_start + make_interval(mins => e.duration_minutes) > now()
      ))
    order by s.scheduled_start
    limit 50
  `;
}

/** A series can only be booked when every remaining date has a place. */
export async function publicAvailability(tx: Tx, s: SessionRow): Promise<PublicLiveEvent> {
  return (await publicAvailabilities(tx, [s]))[0]!;
}

/**
 * The same for a list (the catalog): every series' dates in one query and the places of all
 * dates in another, instead of a query per date.
 */
export async function publicAvailabilities(tx: Tx, sessions: SessionRow[]): Promise<PublicLiveEvent[]> {
  const seriesIds = [...new Set(sessions.flatMap((s) => (s.seriesId ? [s.seriesId] : [])))];
  const series = new Map<string, SessionRow[]>();
  if (seriesIds.length)
    for (const d of await tx<
      SessionRow[]
    >`${SESSION_SELECT(tx)} where s.series_id = any(${seriesIds}::uuid[]) order by s.scheduled_start`)
      series.set(d.seriesId!, [...(series.get(d.seriesId!) ?? []), d]);
  const datesOf = (s: SessionRow) =>
    (s.seriesId ? (series.get(s.seriesId) ?? []) : [s]).filter(
      (d) => ["scheduled", "live"].includes(d.status) && d.capacity !== null,
    );
  const taken = await placesTakenMany(tx, [...new Set(sessions.flatMap((s) => datesOf(s).map((d) => d.id)))]);
  return sessions.map((s) => {
    let seatsLeft: number | null = null;
    for (const d of datesOf(s)) {
      const left = Math.max(0, d.capacity! - (taken.get(d.id) ?? 0));
      seatsLeft = seatsLeft === null ? left : Math.min(seatsLeft, left);
    }
    return { ...toPublicEvent(s), seatsLeft };
  });
}
