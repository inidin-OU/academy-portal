import type { z } from "zod";
import type { Locale, UpdateLiveSessionRequest } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { HttpError, notFound } from "../../errors.js";
import { can, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import * as catalog from "../catalog/repo.js";
import { led } from "./access.js";
import { setPresenters } from "./planning.js";
import { keepDaysFor } from "./recording.js";
import * as repo from "./repo.js";
import { reserveResources } from "./resources.js";
import { reconcileWaitlist } from "./waitlist.js";

/** A change of what was planned: the transaction, who changes it, the session before and the request. */
interface PlanChange {
  tx: Tx;
  user: Claims;
  id: string;
  s: repo.SessionRecord;
  body: z.infer<typeof UpdateLiveSessionRequest>;
}

/** A new time, length, title or place, for the emails to everyone registered (ADR 0091). */
export interface Moved {
  after: repo.SessionRecord;
  people: { id: string; email: string; name: string; locale: Locale | null }[];
  organisation: string;
}

/**
 * What participants agreed to stays: no longer period than they were shown. A recording without
 * one (made before migration 0361) gets one set once, afterwards only shortened (ADR 0309, point 6).
 */
const termsFixed = async ({ tx, id, s }: PlanChange) =>
  !!s.recordingRanAt ||
  (await tx`select 1 from live_recording_consents where session_id = ${id} and decision = 'agreed' limit 1`).length > 0;

const longerThanAgreed = (s: repo.SessionRecord, days: number | undefined) =>
  days !== undefined && s.recordingKeepDays !== null && days > s.recordingKeepDays;

/** After the end only the recording's period can be set (e.g. for one recorded before periods existed). */
async function setPeriodAfterEnd(p: PlanChange, days: number) {
  const { tx, user, id, s } = p;
  if (!s.recordingVideoAssetId) throw new HttpError(409, "no_recording", "this session has no recording");
  if (longerThanAgreed(s, days) && (await termsFixed(p))) {
    throw new HttpError(409, "recording_terms_fixed", "people agreed to this period: it can only be shortened");
  }
  await tx`update live_sessions set recording_keep_days = ${days} where id = ${id}`;
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "live.recording_period_set",
    target: id,
    details: { days },
  });
  return { session: repo.toSession((await repo.getSession(tx, id, user.sub))!), moved: null };
}

/** Whether an attendance rule (kind, share, minutes, length) changes. */
const attendanceRuleChanges = ({ s, body }: PlanChange) =>
  (body.kind !== undefined && body.kind !== s.kind) ||
  (body.attendancePercent !== undefined && body.attendancePercent !== s.attendancePercent) ||
  (body.attendanceMinutes !== undefined && body.attendanceMinutes !== s.attendanceMinutes) ||
  (body.durationMinutes !== undefined && body.durationMinutes !== s.durationMinutes);

/** A venue for sessions in person, mentoring online, and the attendance rules fixed once it started. */
function checkKind(p: PlanChange, kind: string) {
  const { s, body } = p;
  if (kind === "in_person" && !(body.location ?? s.location))
    throw new HttpError(400, "location_required", "enter a venue");
  if (s.mentoringWorkspaceId && kind !== "online") throw new HttpError(409, "mentoring_room", "mentoring stays online");
  if (s.status !== "scheduled" && attendanceRuleChanges(p)) {
    throw new HttpError(409, "attendance_rule_locked", "attendance rules are fixed once the session starts");
  }
}

/** Mentoring calls stay unrecorded and private to the two. */
const opensMentoringRoom = ({ s, body }: PlanChange) =>
  s.mentoringWorkspaceId &&
  ((body.recordingMode !== undefined && body.recordingMode !== "off") ||
    body.visibility !== undefined ||
    body.courseId ||
    body.priceCents ||
    body.presenterIds?.length);

/** The course (not while a lesson points to the session), mentoring kept private, and the way of recording. */
async function checkContent(p: PlanChange) {
  const { tx, id, s, body } = p;
  if (body.courseId !== undefined && body.courseId !== s.courseId) {
    const [used] = await tx`select 1 from learning_objects where type='session' and
      (content->'sessionIds' @> ${tx.json([id])}::jsonb or content->>'seriesId'=${s.seriesId}) limit 1`;
    if (used) throw new HttpError(409, "session_course_locked", "a lesson references this session");
  }
  if (body.courseId && !(await catalog.getCourse(tx, body.courseId))) throw notFound("course");
  // Mentoring calls stay unrecorded and private to the two.
  if (opensMentoringRoom(p)) {
    throw new HttpError(409, "mentoring_room", "a mentoring room stays private and unrecorded");
  }
  // The way of recording stays too once someone agreed or it ran.
  if (
    ((body.recordingScope !== undefined && body.recordingScope !== s.recordingScope) ||
      longerThanAgreed(s, body.recordingKeepDays)) &&
    (await termsFixed(p))
  ) {
    throw new HttpError(
      409,
      "recording_terms_fixed",
      "people agreed to this way of recording and this period: it can only be shortened",
    );
  }
}

/** Not fewer places than are taken, and the waitlist kept while payments from it are pending. */
async function checkPlaces({ tx, id, s, body }: PlanChange) {
  if (body.capacity && body.capacity < (await repo.placesTaken(tx, id)))
    throw new HttpError(409, "below_registrations", "places are already registered or reserved");
  if (body.waitlistEnabled === false && s.waitlistEnabled) {
    const [pending] = await tx`select 1 from orders o join live_sessions d on d.id=o.live_session_id
      where coalesce(d.series_id,d.id)=${s.seriesId ?? s.id} and o.status='pending' limit 1`;
    if (pending)
      throw new HttpError(409, "waitlist_pending_payments", "wait for pending payments before disabling this waitlist");
  }
}

/** Resources and start fixed once it started, no event logistics for private rooms, prices by accounting. */
function checkLogistics({ user, s, body }: PlanChange) {
  const resourceChange =
    body.resourceIds !== undefined &&
    (new Set(body.resourceIds).size !== s.resourceIds.length ||
      body.resourceIds.some((id) => !s.resourceIds.includes(id)));
  const startChange =
    body.scheduledStart !== undefined && Date.parse(body.scheduledStart) !== s.scheduledStart.getTime();
  if (s.status !== "scheduled" && (resourceChange || startChange))
    throw new HttpError(409, "resource_started", "resources and start time are fixed after the session starts");
  if (s.invitees && (body.resourceIds?.length || body.waitlistEnabled))
    throw new HttpError(409, "mentoring_room", "private rooms do not use public event logistics");
  const repriced =
    (body.priceCents !== undefined && body.priceCents !== s.priceCents) ||
    (body.currency !== undefined && body.currency !== s.currency);
  if (repriced && !can(user, "manageFinance"))
    throw new HttpError(403, "price_admin_only", "only accounting sets prices");
}

/** Writes the new plan: what the request names, the rest as it was. */
async function updatePlan({ tx, id, s, body }: PlanChange, kind: string) {
  await tx`
    update live_sessions set
      waitlist_enabled = ${body.waitlistEnabled ?? s.waitlistEnabled},
      kind = ${kind}, location = ${body.location ?? s.location},
      attendance_percent = ${body.attendancePercent ?? s.attendancePercent},
      attendance_minutes = ${body.attendanceMinutes === undefined ? s.attendanceMinutes : body.attendanceMinutes},
      title = ${body.title ?? s.title},
      description = ${body.description ?? s.description},
      scheduled_start = ${body.scheduledStart ?? s.scheduledStart},
      duration_minutes = ${body.durationMinutes ?? s.durationMinutes},
      visibility = ${body.visibility ?? s.visibility},
      capacity = ${body.capacity === undefined ? s.capacity : body.capacity},
      course_id = ${body.courseId === undefined ? s.courseId : body.courseId},
      price_cents = ${body.priceCents === undefined ? s.priceCents : body.priceCents},
      currency = ${body.currency ?? s.currency},
      participant_uploads = ${body.participantUploads ?? s.participantUploads},
      recording_mode = ${kind === "in_person" ? "off" : (body.recordingMode ?? s.recordingMode)},
      recording_started_at = ${body.recordingMode === "off" ? null : s.recordingStartedAt},
      recording_scope = ${body.recordingScope ?? s.recordingScope}
    where id = ${id}
  `;
}

/** Recording planned: a period, the organisation's unless one is named (shown before anyone agrees). */
async function keepPlannedPeriod({ tx, user, id, s, body }: PlanChange, kind: string) {
  const mode = kind === "in_person" ? "off" : (body.recordingMode ?? s.recordingMode);
  if (
    mode !== "off" &&
    (body.recordingKeepDays !== undefined ||
      (s.recordingKeepDays === null && !s.recordingRanAt && !s.recordingVideoAssetId))
  ) {
    await tx`update live_sessions set recording_keep_days = ${await keepDaysFor(tx, user.tid, body.recordingKeepDays)} where id = ${id}`;
  }
}

/** A new time, length, size or set of presenters books the resources anew. */
async function reservePlanned({ tx, user, id, s, body }: PlanChange) {
  if (
    body.resourceIds !== undefined ||
    body.scheduledStart !== undefined ||
    body.durationMinutes !== undefined ||
    body.capacity !== undefined ||
    body.presenterIds !== undefined
  ) {
    const presenters = await tx<
      { userId: string }[]
    >`select user_id from live_session_presenters where session_id=${id}`;
    await reserveResources(
      tx,
      {
        id,
        tenantId: user.tid,
        hostId: s.hostId,
        start: body.scheduledStart ?? s.scheduledStart,
        minutes: body.durationMinutes ?? s.durationMinutes,
        capacity: body.capacity === undefined ? s.capacity : body.capacity,
        presenterIds: presenters.map((p) => p.userId),
      },
      body.resourceIds ?? s.resourceIds,
    );
    await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "live.plan_changed", target: id });
  }
}

/** A new time, length, title or place reaches the calendars of everyone registered (ADR 0091). */
async function movedFor({ tx, user, id, s }: PlanChange, after: repo.SessionRecord): Promise<Moved | null> {
  const changed =
    !s.mentoringWorkspaceId &&
    s.status === "scheduled" &&
    (after.scheduledStart.getTime() !== s.scheduledStart.getTime() ||
      after.durationMinutes !== s.durationMinutes ||
      after.title !== s.title ||
      (after.location ?? null) !== (s.location ?? null));
  return changed
    ? {
        after,
        people: await tx<{ id: string; email: string; name: string; locale: Locale | null; zone: string }[]>`
          select u.id, u.email, u.name, u.locale, ${memberZoneSql(tx, tx`u.id`)} as zone from live_registrations r join users u on u.id = r.user_id
          where r.session_id = ${id} and r.status = 'active' and u.erased_at is null`,
        organisation: (await tx<{ name: string }[]>`select name from tenants where id = ${user.tid}`)[0]!.name,
      }
    : null;
}

/**
 * The host and admins change what was planned (until the session ends): the checks in their order,
 * the change, the resources and the waitlist. Returns the session and, when it moved, whom to tell.
 */
export async function changePlan(tx: Tx, user: Claims, id: string, body: PlanChange["body"]) {
  const s = await led(tx, user, id);
  const p: PlanChange = { tx, user, id, s, body };
  if (s.status === "ended" && Object.keys(body).length === 1 && body.recordingKeepDays !== undefined) {
    return setPeriodAfterEnd(p, body.recordingKeepDays);
  }
  if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
  if (s.status === "cancelled") throw new HttpError(409, "cancelled", "this session was cancelled");
  const kind = body.kind ?? s.kind;
  checkKind(p, kind);
  await checkContent(p);
  await checkPlaces(p);
  checkLogistics(p);
  await updatePlan(p, kind);
  await keepPlannedPeriod(p, kind);
  if (body.presenterIds) await setPresenters(tx, user.tid, id, s.hostId, body.presenterIds);
  await reservePlanned(p);
  const after = (await repo.getSession(tx, id))!;
  await reconcileWaitlist(tx, after);
  const moved = await movedFor(p, after);
  return { session: repo.toSession((await repo.getSession(tx, id, user.sub))!), moved };
}
