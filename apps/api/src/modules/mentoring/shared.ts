/**
 * The rows, selects and mappers that the mentoring route groups share: slots, bookings and workspaces,
 * kept apart from the routes so each group reads the same columns the same way.
 */
import { z } from "zod";
import type {
  Booking,
  MentorSlot,
  MentoringWorkspace,
  MentoringWorkspaceSummary,
  SessionNotes,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { avatarUrl } from "../../auth/session.js";

/** The `:id` route parameter: a UUID. */
export const IdParams = z.object({ id: z.uuid() });
/** Free slots shown per mentor. */
export const SLOTS_SHOWN = 8;
/** Free slots offered inside a workspace. */
export const WORKSPACE_SLOTS_SHOWN = 12;

/** Session notes and the workspace goal are personal: stored encrypted under the tenant's key. */
export const F_NOTES = "bookings.notes";
/** The sealed field of the workspace goal (see F_NOTES). */
export const F_GOAL = "mentoring_workspaces.goal";

/** Whether a database error is an exclusion-constraint violation (code 23P01): a new slot overlaps one. */
export const isExclusionViolation = (err: unknown) =>
  typeof err === "object" && err !== null && (err as { code?: string }).code === "23P01";

/** Every transaction here acts as the signed-in person: private rows show to their members only. */
export const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });

/** A mentor's slot as SLOT_SELECT reads it. */
export interface SlotRow {
  id: string;
  mentorId: string;
  startsAt: Date;
  endsAt: Date;
  booked: boolean;
}

/** A slot row as the API shows it. */
export const toSlot = (s: SlotRow): MentorSlot => ({
  id: s.id,
  startsAt: s.startsAt.toISOString(),
  endsAt: s.endsAt.toISOString(),
  booked: s.booked,
});

/**
 * The select of mentor slots, with whether each one is taken; callers add the where clause. Bookings are private to
 * the two people, so whether a slot is taken comes from mentor_slot_taken().
 */
export const SLOT_SELECT = (tx: Tx) => tx`
  select s.id, s.mentor_id, lower(s.during) as starts_at, upper(s.during) as ends_at, mentor_slot_taken(s.id) as booked
  from mentor_slots s
`;

/** A booking as BOOKING_SELECT reads it, its notes still sealed. */
export interface BookingRow {
  id: string;
  mentorId: string;
  mentorName: string;
  learnerId: string;
  learnerName: string;
  topic: string;
  startsAt: Date;
  endsAt: Date;
  status: Booking["status"];
  liveSessionId: string;
  workspaceId: string;
  notes: SessionNotes | null;
}

/** The select of bookings with both people's names and the slot's times; callers add the where clause. */
export const BOOKING_SELECT = (tx: Tx) => tx`
  select b.id, b.mentor_id, mu.name as mentor_name, b.learner_id, lu.name as learner_name, b.topic,
         lower(s.during) as starts_at, upper(s.during) as ends_at, b.status, b.live_session_id, b.workspace_id, b.notes
  from bookings b
  join mentor_slots s on s.id = b.slot_id
  join users mu on mu.id = b.mentor_id
  join users lu on lu.id = b.learner_id
`;

/** A booking row as the API shows it; the caller has opened the notes already. */
export const toBooking = (b: BookingRow): Booking => ({
  id: b.id,
  mentor: { id: b.mentorId, name: b.mentorName },
  learner: { id: b.learnerId, name: b.learnerName },
  topic: b.topic,
  startsAt: b.startsAt.toISOString(),
  endsAt: b.endsAt.toISOString(),
  status: b.status,
  liveSessionId: b.liveSessionId,
  workspaceId: b.workspaceId,
  notes: b.notes,
});

/** A workspace as WORKSPACE_SELECT reads it, with its counts, credits and next session; the goal still sealed. */
export interface WorkspaceRow {
  id: string;
  title: string;
  status: MentoringWorkspace["status"];
  mentorId: string;
  mentorName: string;
  mentorAvatar: string | null;
  menteeId: string;
  menteeName: string;
  menteeAvatar: string | null;
  goal: unknown;
  sessionsHeld: number;
  sessionsPlanned: number;
  unread: number;
  progress: number | null;
  openTasks: number;
  creditsAny: boolean;
  creditsRemaining: number;
  creditsTotal: number;
  creditsUntil: Date | null;
  nextBookingId: string | null;
  nextTopic: string | null;
  nextStartsAt: Date | null;
  nextEndsAt: Date | null;
  nextLiveSessionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The select of the workspaces `userId` is a member of; callers append `and …` or an order. Row-level security shows
 * workspaces to their two members only; the explicit filter says the same in code.
 */
export const WORKSPACE_SELECT = (tx: Tx, userId: string) => tx`
  select w.id, w.title, w.status, w.goal, w.created_at, w.updated_at,
         w.mentor_id, mu.name as mentor_name, mu.avatar_key as mentor_avatar,
         w.mentee_id, eu.name as mentee_name, eu.avatar_key as mentee_avatar,
         (select count(*)::int from bookings b join mentor_slots s on s.id = b.slot_id
           where b.workspace_id = w.id and (b.status = 'completed' or (b.status = 'booked' and upper(s.during) <= now()))) as sessions_held,
         (select count(*)::int from bookings b join mentor_slots s on s.id = b.slot_id
           where b.workspace_id = w.id and b.status = 'booked' and upper(s.during) > now()) as sessions_planned,
         (select count(*)::int from mentoring_messages m
           where m.workspace_id = w.id and m.author_id is distinct from ${userId} and m.deleted_at is null
             and m.created_at > coalesce((select r.last_read_at from mentoring_reads r where r.workspace_id = w.id and r.user_id = ${userId}), '-infinity')) as unread,
         (select round(avg(mentoring_milestone_progress(ms.id)))::int from mentoring_milestones ms where ms.workspace_id = w.id) as progress,
         (select count(*)::int from mentoring_tasks t where t.workspace_id = w.id and t.assignee_id = ${userId} and t.done_at is null) as open_tasks,
         c.credits_any, c.credits_remaining, c.credits_total, c.credits_until,
         n.next_booking_id, n.next_topic, n.next_starts_at, n.next_ends_at, n.next_live_session_id
  from mentoring_workspaces w
  join users mu on mu.id = w.mentor_id
  join users eu on eu.id = w.mentee_id
  left join lateral (
    select b.id as next_booking_id, b.topic as next_topic, lower(s.during) as next_starts_at, upper(s.during) as next_ends_at,
           b.live_session_id as next_live_session_id
    from bookings b join mentor_slots s on s.id = b.slot_id
    where b.workspace_id = w.id and b.status = 'booked' and upper(s.during) > now()
    order by lower(s.during) limit 1
  ) n on true
  left join lateral (
    select count(*) > 0 as credits_any,
           coalesce(sum(pu.sessions_total - pu.sessions_used) filter (where pu.status = 'active' and pu.sessions_used < pu.sessions_total and (pu.valid_until is null or pu.valid_until > now())), 0)::int as credits_remaining,
           coalesce(sum(pu.sessions_total) filter (where pu.status = 'active'), 0)::int as credits_total,
           min(pu.valid_until) filter (where pu.status = 'active' and pu.sessions_used < pu.sessions_total and pu.valid_until > now()) as credits_until
    from mentoring_purchases pu where pu.workspace_id = w.id
  ) c on true
  where ${userId} in (w.mentor_id, w.mentee_id)
`;

/** A workspace row as the list shows it, from the viewer's side (`role`). */
export const toSummary = (w: WorkspaceRow, userId: string): MentoringWorkspaceSummary => ({
  id: w.id,
  title: w.title,
  status: w.status,
  role: w.mentorId === userId ? "mentor" : "mentee",
  mentor: { id: w.mentorId, name: w.mentorName, avatarUrl: avatarUrl(w.mentorAvatar) },
  mentee: { id: w.menteeId, name: w.menteeName, avatarUrl: avatarUrl(w.menteeAvatar) },
  nextSession: w.nextBookingId
    ? {
        bookingId: w.nextBookingId,
        topic: w.nextTopic!,
        startsAt: w.nextStartsAt!.toISOString(),
        endsAt: w.nextEndsAt!.toISOString(),
        liveSessionId: w.nextLiveSessionId!,
      }
    : null,
  sessionsHeld: w.sessionsHeld,
  sessionsPlanned: w.sessionsPlanned,
  unread: w.unread,
  progress: w.progress,
  openTasks: w.openTasks,
  credits: w.creditsAny
    ? { remaining: w.creditsRemaining, total: w.creditsTotal, validUntil: w.creditsUntil?.toISOString() ?? null }
    : null,
  createdAt: w.createdAt.toISOString(),
  updatedAt: w.updatedAt.toISOString(),
});

/** The booking `id` when `userId` is its mentor or its learner; anyone else gets 404. */
export async function ownBooking(tx: Tx, userId: string, id: string) {
  const [row] = await tx<BookingRow[]>`${BOOKING_SELECT(tx)} where b.id = ${id}`;
  if (!row || (row.learnerId !== userId && row.mentorId !== userId)) throw notFound("booking");
  return row;
}

/** The workspace `id` when `userId` is one of its two members; everyone else (staff and admins included) gets 404. */
export async function ownWorkspace(tx: Tx, userId: string, id: string): Promise<WorkspaceRow> {
  const [row] = await tx<WorkspaceRow[]>`${WORKSPACE_SELECT(tx, userId)} and w.id = ${id}`;
  if (!row) throw notFound("workspace");
  return row;
}
