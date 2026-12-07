/** The live session row: how it is selected and mapped to the contract, and the lookups that build on it. */
import type {
  BreakoutRoom,
  LiveSession,
  LiveSessionStatus,
  LiveVisibility,
  Presenting,
  RecordingMode,
  RecordingScope,
  SeriesPart,
} from "@academy/contracts";
import type { Tx } from "../../../db/client.js";

/** A live session as read from the database, with the viewer's view of it. */
export interface SessionRow {
  waitlistEnabled: boolean;
  resourceIds: string[];
  kind: "online" | "in_person";
  location: string;
  attendancePercent: number;
  attendanceMinutes: number | null;
  id: string;
  tenantId: string;
  courseId: string | null;
  title: string;
  description: string;
  status: LiveSessionStatus;
  scheduledStart: Date;
  startedAt: Date | null;
  endedAt: Date | null;
  hostId: string;
  hostName: string;
  breakoutsOpen: boolean;
  breakoutsEndAt: Date | null;
  participantUploads: boolean;
  captionsOn: boolean;
  captionsLanguage: string | null;
  recordingMode: RecordingMode;
  recordingStartedAt: Date | null;
  recordingVideoAssetId: string | null;
  recordingLearningObjectId: string | null;
  recordingScope: RecordingScope;
  recordingKeepDays: number | null;
  /** The transcript's period: the session's recording period, else the organisation's (ADR 0333). */
  transcriptKeepDays: number;
  recordingRanAt: Date | null;
  recordingHiddenAt: Date | null;
  recordingExpiredAt: Date | null;
  courseStatus: string | null;
  courseTitle: string | null;
  presenting: Presenting | null;
  /** Whether the viewer may learn in the session's course (true without a course). */
  courseAccessible: boolean;
  invitees: string[] | null;
  /** A mentoring workspace's room: its two members only (row-level security says the same). */
  mentoringWorkspaceId: string | null;
  /** The viewer was removed from this session by a moderator. */
  viewerRemoved: boolean;
  durationMinutes: number;
  visibility: LiveVisibility;
  capacity: number | null;
  inviteCode: string;
  /** Active registrations. */
  registrations: number;
  viewerRegistered: boolean;
  /** The viewer is one of the session's planned co-presenters. */
  viewerPresenter: boolean;
  priceCents: number | null;
  currency: string;
  breakoutRooms: BreakoutRoom[];
  seriesId: string | null;
  seriesIndex: number | null;
  seriesCount: number | null;
}

/** The series a session is part of, or null for a single date. */
export const seriesOf = (s: SessionRow): SeriesPart | null =>
  s.seriesId && s.seriesIndex && s.seriesCount ? { id: s.seriesId, index: s.seriesIndex, count: s.seriesCount } : null;

/** A session as the contract shows it to the people in it. */
export const toSession = (s: SessionRow): LiveSession => ({
  waitlistEnabled: s.waitlistEnabled,
  resourceIds: s.resourceIds,
  kind: s.kind,
  location: s.location,
  attendancePercent: s.attendancePercent,
  attendanceMinutes: s.attendanceMinutes,
  id: s.id,
  title: s.title,
  description: s.description,
  status: s.status,
  scheduledStart: s.scheduledStart.toISOString(),
  startedAt: s.startedAt?.toISOString() ?? null,
  endedAt: s.endedAt?.toISOString() ?? null,
  courseId: s.courseId,
  courseTitle: s.courseTitle,
  hostId: s.hostId,
  hostName: s.hostName,
  breakoutsOpen: s.breakoutsOpen,
  participantUploads: s.participantUploads,
  breakoutsEndAt: s.breakoutsOpen ? (s.breakoutsEndAt?.toISOString() ?? null) : null,
  recordingMode: s.recordingMode,
  captions: { on: s.captionsOn, language: s.captionsLanguage, keepDays: s.transcriptKeepDays },
  recordingNow: s.recordingStartedAt !== null,
  hasRecording: s.recordingVideoAssetId !== null,
  recordingLearningObjectId: s.recordingLearningObjectId,
  recordingScope: s.recordingScope,
  recordingKeepDays: s.recordingKeepDays,
  recordingRan: s.recordingRanAt !== null,
  recordingHidden: s.recordingHiddenAt !== null,
  recordingExpired: s.recordingExpiredAt !== null,
  private: s.invitees !== null,
  mentoringWorkspaceId: s.mentoringWorkspaceId,
  presenting: s.presenting,
  durationMinutes: s.durationMinutes,
  visibility: s.visibility,
  capacity: s.capacity,
  registrations: s.registrations,
  registered: s.viewerRegistered,
  priceCents: s.priceCents,
  currency: s.currency,
  breakoutRooms: s.breakoutsOpen ? s.breakoutRooms : [],
  series: seriesOf(s),
});

/** The select of a session row; with a viewer it also says what that viewer may see and has done. */
export const SESSION_SELECT = (tx: Tx, viewerId?: string) => tx`
  select s.*, u.name as host_name, c.status as course_status, c.title as course_title,
         coalesce(s.recording_keep_days, (select t.live_recording_keep_days from tenants t where t.id = s.tenant_id), 90) as transcript_keep_days,
         array(select r.resource_id from live_session_resources r where r.session_id=s.id order by r.resource_id) as resource_ids,
         ${
           viewerId
             ? // Sessions outside a course are for members; catalog customers see only their courses' sessions.
               tx`(case when s.course_id is null then exists (select 1 from users v where v.id = ${viewerId} and not v.external)
                        else course_access(s.course_id, ${viewerId}) end)`
             : tx`(s.course_id is null or c.status = 'published')`
         } as course_accessible,
         ${
           viewerId
             ? tx`exists (select 1 from live_participants r where r.session_id = s.id and r.user_id = ${viewerId} and r.removed_at is not null)`
             : tx`false`
         } as viewer_removed,
         (select count(*)::int from live_registrations g where g.session_id = s.id and g.status = 'active') as registrations,
         (case when s.series_id is not null then (select count(*)::int from live_sessions x where x.series_id = s.series_id) end) as series_count,
         coalesce((
           select jsonb_agg(jsonb_build_object('number', b.number, 'name', b.name, 'whiteboardId', b.whiteboard_id, 'boardOpen', b.board_open) order by b.number)
           from live_breakout_rooms b where b.session_id = s.id
         ), '[]'::jsonb) as breakout_rooms,
         ${
           viewerId
             ? tx`exists (select 1 from live_registrations g where g.session_id = s.id and g.user_id = ${viewerId} and g.status = 'active')`
             : tx`false`
         } as viewer_registered,
         ${viewerId ? tx`exists (select 1 from live_session_presenters p where p.session_id = s.id and p.user_id = ${viewerId})` : tx`false`} as viewer_presenter
  from live_sessions s
  join users u on u.id = s.host_id
  left join courses c on c.id = s.course_id
`;

/** One session as the viewer sees it, if it exists. */
export async function getSession(tx: Tx, id: string, viewerId?: string): Promise<SessionRow | undefined> {
  const [row] = await tx<SessionRow[]>`${SESSION_SELECT(tx, viewerId)} where s.id = ${id}`;
  return row;
}

/** Up to 100 sessions, of one course or all: live first, then the next scheduled, then the latest ended. */
export async function listSessions(tx: Tx, viewerId?: string, courseId?: string): Promise<SessionRow[]> {
  return tx<SessionRow[]>`
    ${SESSION_SELECT(tx, viewerId)}
    ${courseId ? tx`where s.course_id=${courseId}` : tx``}
    order by case s.status when 'live' then 0 when 'scheduled' then 1 else 2 end,
             case when s.status = 'ended' then null else s.scheduled_start end asc,
             s.ended_at desc nulls last
    limit 100
  `;
}

/**
 * All dates of a session's series, earliest first (just the session itself without a series); callers drop ended
 * ones.
 */
export async function seriesSessions(tx: Tx, s: SessionRow): Promise<SessionRow[]> {
  if (!s.seriesId) return [s];
  return tx<SessionRow[]>`${SESSION_SELECT(tx)} where s.series_id = ${s.seriesId} order by s.scheduled_start`;
}
