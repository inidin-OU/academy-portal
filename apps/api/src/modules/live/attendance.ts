/** Attendance of live sessions: observed minutes, the confirmation sheet, and crediting or revoking session lessons. */
import {
  can,
  SessionContent,
  type AttendanceMarkRequest,
  type AttendanceSheet,
  type Role,
  type SessionLesson,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { rolesInForce, type Claims, type SessionScope } from "../../auth/plugin.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { complete, studyable } from "../learning/routes.js";
import { managedUserIds } from "../teams/management.js";
import { completion } from "../teams/records.js";
import { canSee } from "./access.js";
import * as repo from "./repo.js";

/** The person acting, as stored now (name, e-mail, roles in force); refused if erased or suspended. */
export async function attendanceActor(tx: Tx, user: Claims, session?: SessionScope | null) {
  const [person] = await tx<{ roles: Role[]; name: string; email: string }[]>`select roles,name,email from users
    where id=${user.sub} and erased_at is null and suspended_at is null`;
  if (!person) throw forbidden();
  return { ...user, ...person, roles: rolesInForce(person.roles, session ?? { roles: user.roles, paused: false }) };
}

async function sessionScope(tx: Tx, user: Claims, id: string) {
  const s = await repo.getSession(tx, id, user.sub);
  if (!s || s.mentoringWorkspaceId || s.invitees) throw notFound("session");
  const lead = (can(user, "teach") && (s.hostId === user.sub || s.viewerPresenter)) || can(user, "manageOrg");
  const managed = await managedUserIds(tx, user.sub);
  if (!lead && !canSee(s, user) && !managed.length) throw notFound("session");
  return { s, lead, managed };
}

/** One attendance event of a session (LiveKit webhook or heartbeat). */
export interface Observation {
  userId: string | null;
  roomSid: string;
  participantSid: string;
  kind: string;
  occurredAt: Date;
}
/** Union of intervals: reconnects, parallel tabs and breakout switches never double-count. */
export function observedMinutes(events: Observation[], userId: string, start: number, end: number) {
  const own = events.filter((e) => e.userId === userId).sort((a, b) => +a.occurredAt - +b.occurredAt);
  const media = own.filter((e) => e.kind !== "heartbeat");
  const intervals: [number, number][] = [];
  if (media.length) {
    for (const join of media.filter((e) => e.kind === "participant_joined")) {
      const stop = events
        .filter(
          (e) =>
            e.roomSid === join.roomSid &&
            +e.occurredAt >= +join.occurredAt &&
            (e.kind === "room_finished" || (e.kind === "participant_left" && e.participantSid === join.participantSid)),
        )
        .reduce((n, e) => Math.min(n, +e.occurredAt), end);
      intervals.push([Math.max(start, +join.occurredAt), Math.min(end, stop)]);
    }
  } else {
    const previous = new Map<string, number>();
    for (const e of own) {
      const at = +e.occurredAt,
        prev = previous.get(e.participantSid);
      if (prev !== undefined && at - prev <= 90_000) intervals.push([Math.max(start, prev), Math.min(end, at)]);
      previous.set(e.participantSid, at);
    }
  }
  let total = 0,
    until = start;
  for (const [a, b] of intervals.sort((a, b) => a[0] - b[0])) {
    if (b > Math.max(a, until)) total += b - Math.max(a, until);
    until = Math.max(until, b);
  }
  return {
    minutes: Math.floor(total / 60_000),
    source: media.length ? ("livekit" as const) : own.length ? ("heartbeat" as const) : ("manual" as const),
  };
}

/** The attendance sheet: leads see everyone, others themselves and the people they manage. */
export async function attendanceSheet(tx: Tx, user: Claims, id: string): Promise<AttendanceSheet> {
  const { s, lead, managed } = await sessionScope(tx, user, id);
  const people = await tx<{ id: string; name: string }[]>`select u.id,u.name from users u
    where u.erased_at is null and u.suspended_at is null
      and ${lead ? tx`true` : tx`u.id in ${tx([user.sub, ...managed])}`}
      and (exists(select 1 from live_participants p where p.session_id=${id} and p.user_id=u.id and p.removed_at is null)
        or exists(select 1 from live_registrations r where r.session_id=${id} and r.user_id=u.id and r.status='active')
        or exists(select 1 from live_attendance_marks m where m.session_id=${id} and m.user_id=u.id)) order by u.name,u.id`;
  if (!lead && !people.length) throw notFound("attendance");
  const ids = people.map((p) => p.id);
  const events = ids.length
    ? await tx<Observation[]>`select user_id,room_sid,participant_sid,kind,occurred_at from live_attendance_events
    where session_id=${id} and (user_id is null or user_id in ${tx(ids)})`
    : [];
  const marks = ids.length
    ? await tx<
        {
          userId: string;
          status: AttendanceMarkRequest["status"];
          minutes: number;
          note: string;
          revision: number;
          confirmedBy: string;
          confirmedAt: Date;
          credited: boolean;
        }[]
      >`
    select m.user_id,m.status,m.minutes,m.note,m.revision,u.name as confirmed_by,m.confirmed_at,
      exists(select 1 from live_attendance_bookings b where b.session_id=m.session_id and b.user_id=m.user_id and b.credited_at is not null) as credited from live_attendance_marks m
    join users u on u.id=m.confirmed_by where m.session_id=${id} and m.user_id in ${tx(ids)}`
    : [];
  const threshold = s.attendanceMinutes ?? (s.durationMinutes * s.attendancePercent) / 100;
  return {
    session: repo.toSession(s),
    canConfirm: lead && s.status === "ended",
    rows: people.map((p) => {
      const observation = observedMinutes(events, p.id, +(s.startedAt ?? new Date()), +(s.endedAt ?? new Date()));
      const mark = marks.find((m) => m.userId === p.id);
      return {
        userId: p.id,
        name: p.name,
        observedMinutes: observation.minutes,
        source: observation.source,
        suggested: observation.minutes >= threshold ? "present" : "absent",
        status: mark?.status ?? null,
        minutes: mark?.minutes ?? null,
        note: mark?.note ?? null,
        revision: mark?.revision ?? 0,
        credited: mark?.credited ?? false,
        confirmedBy: mark?.confirmedBy ?? null,
        confirmedAt: mark?.confirmedAt.toISOString() ?? null,
      };
    }),
  };
}

/** References stay in the same course and exclude private mentoring. */
export async function validateSessionContent(tx: Tx, courseId: string, content: Record<string, unknown>) {
  const c = SessionContent.parse(content);
  const sessions = await tx<{ id: string }[]>`select id from live_sessions where course_id=${courseId}
    and mentoring_workspace_id is null and invitees is null and status <> 'cancelled'
    and ${c.seriesId ? tx`series_id=${c.seriesId}` : tx`id in ${tx(c.sessionIds)}`}`;
  if (!sessions.length || (!c.seriesId && sessions.length !== new Set(c.sessionIds).size))
    throw new HttpError(400, "invalid_session_selection", "choose sessions of this course");
}

/** The dates a session lesson offers the learner, and the one they booked. */
export async function sessionLesson(tx: Tx, user: Claims, id: string): Promise<SessionLesson> {
  const ctx = await studyable(tx, user, id);
  if (ctx.learningObject.type !== "session") throw notFound("session lesson");
  const content = SessionContent.parse(ctx.learningObject.content);
  const ids = await tx<{ id: string }[]>`select id from live_sessions where course_id=${ctx.courseId}
    and mentoring_workspace_id is null and invitees is null and ${content.seriesId ? tx`series_id=${content.seriesId}` : tx`id in ${tx(content.sessionIds)}`}
    order by scheduled_start,id`;
  const sessions = [];
  for (const item of ids) {
    const s = await repo.getSession(tx, item.id, user.sub);
    if (s && canSee(s, user)) sessions.push(repo.toSession(s));
  }
  const [booking] = await tx<
    { sessionId: string }[]
  >`select session_id from live_attendance_bookings where user_id=${user.sub}
    and learning_object_id=${id} order by booked_at desc,id desc limit 1`;
  return { sessions, bookedSessionId: booking?.sessionId ?? null };
}

/** Books a date for a session lesson, registering for it; an earlier uncredited choice is replaced. */
export async function bookSessionLesson(tx: Tx, user: Claims, id: string, sessionId: string) {
  await tx`select id from tenants where id=${user.tid} for update`;
  user = await attendanceActor(tx, user);
  await tx`select id from users where id=${user.sub} for update`;
  const options = await sessionLesson(tx, user, id);
  if (!options.sessions.some((s) => s.id === sessionId)) throw notFound("session");
  const s = (await repo.getSession(tx, sessionId, user.sub))!;
  if (s.status !== "scheduled" && s.status !== "live")
    throw new HttpError(409, "session_closed", "choose an upcoming date");
  if (s.priceCents !== null && !s.viewerRegistered)
    throw new HttpError(409, "payment_required", "register through checkout first");
  let isNew = false;
  try {
    isNew = await repo.registerOne(tx, { s, userId: user.sub, source: "catalog" });
  } catch (e) {
    if (e instanceof repo.RegistrationError) throw new HttpError(409, "session_full", "session unavailable");
    throw e;
  }
  // Replacing a choice never cancels a paid registration or removes credited history.
  await tx`delete from live_attendance_bookings where user_id=${user.sub} and learning_object_id=${id} and credited_at is null`;
  await tx`insert into live_attendance_bookings(tenant_id,session_id,user_id,learning_object_id)
    values(${user.tid},${sessionId},${user.sub},${id}) on conflict do nothing`;
  return { ok: true, isNew };
}

/**
 * Confirms one person's attendance on an ended session. Marking someone no longer present withdraws the
 * credentials that rested on it (only when confirmed); marking present credits their session lessons.
 */
export async function confirmAttendance(
  tx: Tx,
  user: Claims,
  id: string,
  personId: string,
  body: AttendanceMarkRequest,
) {
  await tx`select id from tenants where id=${user.tid} for update`;
  user = await attendanceActor(tx, user);
  const sheet = await attendanceSheet(tx, user, id);
  if (!sheet.canConfirm) throw forbidden();
  const row = sheet.rows.find((p) => p.userId === personId);
  if (!row) throw notFound("attendee");
  if (row.revision !== body.revision) throw new HttpError(409, "attendance_changed", "reload the attendance sheet");
  const bookings = await tx<
    { id: string; learningObjectId: string | null; creditedAt: Date | null; revokedAt: Date | null }[]
  >`select id,learning_object_id,credited_at,revoked_at
    from live_attendance_bookings where session_id=${id} and user_id=${personId} for update`;
  const revoke =
    body.status !== "present" && row.status === "present" && bookings.some((b) => b.creditedAt && !b.revokedAt);
  if (revoke && body.confirmRevocation !== true)
    throw new HttpError(
      409,
      "attendance_revocation_required",
      "explicitly confirm withdrawal of dependent credentials",
    );
  if (body.status === "present" && bookings.some((b) => b.revokedAt))
    throw new HttpError(409, "attendance_revoked", "revoked evidence cannot be reused; book a new date");
  const revision = body.revision + 1;
  await tx`insert into live_attendance_marks(tenant_id,session_id,user_id,status,minutes,note,revision,confirmed_by)
    values(${user.tid},${id},${personId},${body.status},${body.minutes},${body.note},${revision},${user.sub})
    on conflict(session_id,user_id) do update set status=excluded.status,minutes=excluded.minutes,note=excluded.note,
      revision=excluded.revision,confirmed_by=excluded.confirmed_by,confirmed_at=now()`;
  await tx`insert into live_attendance_history(tenant_id,session_id,user_id,status,minutes,note,revision,actor_id)
    values(${user.tid},${id},${personId},${body.status},${body.minutes},${body.note},${revision},${user.sub})`;
  const c: Confirmation = { tx, user, id, personId, sheet, revokedBadges: [], invalidatedRecords: [] };
  const { revokedBadges, invalidatedRecords } = c;
  if (revoke) for (const b of bookings.filter((b) => b.creditedAt && !b.revokedAt)) await revokeBooking(c, b);
  if (body.status === "present") for (const b of bookings.filter((b) => !b.creditedAt)) await creditBooking(c, b);
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: revoke ? "live.attendance_revoked" : "live.attendance_confirmed",
    target: `session:${id}`,
    details: {
      userId: personId,
      status: body.status,
      minutes: body.minutes,
      revision,
      revokedBadges,
      invalidatedRecords,
    },
  });
  return { ok: true, revokedBadges: revokedBadges.length, invalidatedRecords: invalidatedRecords.length };
}

/** One confirmation under way: who confirms whom for which session, and what it has taken back so far. */
interface Confirmation {
  tx: Tx;
  user: Claims;
  id: string;
  personId: string;
  sheet: AttendanceSheet;
  revokedBadges: string[];
  invalidatedRecords: string[];
}

/** Withdraws a credited booking: its progress, the rounds and badges that rested on it. */
async function revokeBooking(c: Confirmation, b: { id: string }): Promise<void> {
  const { tx, user, personId, revokedBadges, invalidatedRecords } = c;
  await tx`update live_attendance_bookings set revoked_at=now() where id=${b.id}`;
  await tx`update lo_progress set status='in_progress',completed_at=null,updated_at=now()
      where attendance_booking_id=${b.id} and status='completed'`;
  // Each dependent round, a course's or a programme's (ADR 0073): still complete without this
  // attendance (an elective block met by another course) it stays and only forgets the booking.
  const dependent = await tx<{ id: string; requirementId: string; dueAt: Date; openedAt: Date; courseId: string }[]>`
      select r.id,r.requirement_id,r.due_at,r.opened_at,q.course_id from training_records r join training_requirements q on q.id=r.requirement_id
      where r.status='completed' and r.id in (select record_id from training_attendance_evidence where booking_id=${b.id}) for update of r`;
  const records: { id: string; requirementId: string; dueAt: Date }[] = [];
  for (const r of dependent) {
    if ((await completion(tx, r.courseId, personId, r.openedAt)).complete) {
      await tx`delete from badge_attendance_evidence where booking_id=${b.id} and badge_id in (select id from badges where training_record_id=${r.id})`;
      await tx`delete from training_attendance_evidence where booking_id=${b.id} and record_id=${r.id}`;
      continue;
    }
    await tx`update training_records set status='dropped',dropped_at=now() where id=${r.id}`;
    records.push(r);
  }
  const badges = await tx<{ id: string }[]>`update badges set revoked_at=now() where revoked_at is null and id in
      (select badge_id from badge_attendance_evidence where booking_id=${b.id}) returning id`;
  revokedBadges.push(...badges.map((x) => x.id));
  for (const record of records) {
    invalidatedRecords.push(record.id);
    // Retain the invalidated round and its original deadline; open a replacement only while assigned.
    await tx`insert into training_records(tenant_id,requirement_id,user_id,due_at)
        select ${user.tid},q.id,${personId},${record.dueAt} from training_requirements q
        join team_members m on m.team_id=q.team_id and m.user_id=${personId}
        where q.id=${record.requirementId} and q.archived_at is null
          and not exists(select 1 from training_records r where r.requirement_id=q.id and r.user_id=${personId} and r.status='open')
        on conflict do nothing`;
  }
}

/** Credits an uncredited booking's session lesson, unless it no longer counts (gone, other dates, newer round). */
async function creditBooking(c: Confirmation, b: { id: string; learningObjectId: string | null }): Promise<void> {
  const { tx, user, id, personId, sheet } = c;
  if (!b.learningObjectId) return;
  const [person] = await tx<
    { name: string; email: string; roles: Role[] }[]
  >`select name,email,roles from users where id=${personId}`;
  const learner: Claims = { sub: personId, tid: user.tid, ...person! };
  let ctx: Awaited<ReturnType<typeof studyable>>;
  try {
    ctx = await studyable(tx, learner, b.learningObjectId);
  } catch (e) {
    if (e instanceof HttpError && e.statusCode === 404) return;
    throw e;
  }
  const selection = SessionContent.parse(ctx.learningObject.content);
  if (!(selection.sessionIds.includes(id) || (selection.seriesId && sheet.session.series?.id === selection.seriesId)))
    return;
  // A round opened after the session, of this course or of a programme holding it, wants newer attendance.
  const [newer] = await tx`select 1 from training_records r join training_requirements q on q.id=r.requirement_id
      where r.user_id=${personId} and r.status='open' and r.opened_at > ${sheet.session.endedAt!}::timestamptz
        and (q.course_id=${ctx.courseId} or q.course_id in (
          select b.program_id from program_blocks b join program_courses pc on pc.block_id=b.id where pc.course_id=${ctx.courseId}))`;
  if (newer) return;
  const [existing] =
    await tx`select 1 from lo_progress where user_id=${personId} and learning_object_id=${b.learningObjectId} and status='completed'`;
  if (existing) return;
  await tx`insert into lo_progress(tenant_id,user_id,learning_object_id,attendance_booking_id)
      values(${user.tid},${personId},${b.learningObjectId},${b.id}) on conflict(user_id,learning_object_id)
      do update set attendance_booking_id=excluded.attendance_booking_id`;
  await complete(tx, learner, ctx);
  await tx`update live_attendance_bookings set credited_at=now() where id=${b.id}`;
}
