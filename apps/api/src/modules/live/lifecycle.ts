import type { Locale } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { Claims } from "../../auth/plugin.js";
import { isModerator, led, requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { lockLive, liveActor } from "./logistics-common.js";
import * as repo from "./repo.js";
import { liveState } from "./state.js";
import { reconcileWaitlist } from "./waitlist.js";

/** Joins (idempotently): returns the full room state and whether the person is new in the room. */
export async function joinSession(c: LiveContext, tx: Tx, user: Claims, id: string) {
  await lockLive(tx, user.tid);
  const current = await liveActor(tx, user);
  const s = await visible(tx, current, id);
  if (s.waitlistEnabled && !s.viewerRegistered && !s.viewerPresenter && !isModerator(s, current))
    throw new HttpError(409, "registration_required", "register before joining this session");
  if (s.kind === "in_person") throw new HttpError(409, "in_person_session", "use the session venue");
  if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
  if (s.status === "cancelled") throw new HttpError(409, "cancelled", "this session was cancelled");
  const existed = (await repo.participants(tx, id)).some((p) => p.userId === user.sub);
  // In a mentoring room the two are equals: the mentee presents too (camera, microphone, screen).
  const role = s.hostId === user.sub ? "host" : s.viewerPresenter || s.mentoringWorkspaceId ? "presenter" : "attendee";
  await repo.upsertParticipant(tx, user.tid, id, user.sub, role);
  return { result: await liveState(c, tx, s, user), isNew: !existed };
}

/**
 * Calls a planned session off; returns the people registered, the organisation's name and how many
 * paid registrations are to be refunded.
 */
export async function cancelSession(tx: Tx, user: Claims, id: string) {
  const s = await led(tx, user, id);
  if (s.status !== "scheduled")
    throw new HttpError(
      409,
      s.status === "cancelled" ? "cancelled" : "already_started",
      "only planned sessions can be cancelled",
    );
  await tx`update live_sessions set status = 'cancelled', cancelled_at = now() where id = ${id}`;
  await reconcileWaitlist(tx, (await repo.getSession(tx, id))!);
  const people = await tx<{ id: string; email: string; name: string; locale: Locale | null; zone: string }[]>`
    select u.id, u.email, u.name, u.locale, ${memberZoneSql(tx, tx`u.id`)} as zone from live_registrations r join users u on u.id = r.user_id
    where r.session_id = ${id} and r.status = 'active' and u.erased_at is null
  `;
  const [paid] = await tx<
    { n: number }[]
  >`select count(*)::int as n from orders where live_session_id = ${id} and status = 'paid'`;
  const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${user.tid}`;
  return { s, people: [...people], organisation: org!.name, refundsDue: paid!.n };
}

/** Ends a live session: stage, hands, breakouts and open polls are closed, and the event sums it up. */
export async function endSession(tx: Tx, user: Claims, id: string) {
  const s = await led(tx, user, id);
  requireLive(s);
  await tx`update live_sessions set status = 'ended', ended_at = now(), breakouts_open = false, breakouts_end_at = null, presenting = null, recording_started_at = null where id = ${id}`;
  await tx`update live_participants set on_stage = false, hand_raised = false, breakout_room = null where session_id = ${id}`;
  await tx`delete from live_breakout_rooms where session_id = ${id}`;
  await tx`update live_polls set status = 'closed', closed_at = now() where session_id = ${id} and status = 'open'`;
  const attendees = (await repo.participants(tx, id)).length;
  const open = (await repo.questions(tx, id, user.sub)).filter((q) => q.status === "open");
  const pollSummary = (await repo.polls(tx, id, user.sub, true)).map((p) => ({
    id: p.id,
    question: p.question,
    totalVotes: p.totalVotes,
    correctRate:
      p.correctOptionId && p.totalVotes
        ? (p.options.find((o) => o.id === p.correctOptionId)?.votes ?? 0) / p.totalVotes
        : null,
  }));
  const durationMs = s.startedAt ? Date.now() - s.startedAt.getTime() : 0;
  await appendEvent(
    tx,
    user.tid,
    "session.ended",
    {
      sessionId: id,
      title: s.title,
      courseId: s.courseId,
      durationMs,
      attendeeCount: attendees,
      unansweredQuestions: open.map((q) => ({ id: q.id, text: q.text, votes: q.votes })),
      polls: pollSummary,
    },
    `live-sessions/${id}`,
  );
}
