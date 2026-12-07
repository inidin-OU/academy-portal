/** Fulfilling paid orders: enrolment, live places, revocation and the confirmation mail once payment is in. */
import type { FastifyBaseLogger } from "fastify";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import type { Mailer } from "../../mail/mailer.js";
import * as live from "../live/repo.js";
import { sendRegistrationMail } from "../live/mail.js";
import { lockLive } from "../live/logistics-common.js";
import { joinWaitlist, completeWaitlistBooking, reconcileWaitlist, leaveWaitlist } from "../live/waitlist.js";
import { grantPackage, refundPackage } from "../mentoring/packages.js";
import { confirmOrder, type Confirm } from "./confirmation.js";
import { orderItem, type PaidOrder } from "./items.js";
import { registrantOf } from "./repo.js";

/** Gives a place in a course: an existing place keeps its due date; a revoked one is opened again. */
export async function enroll(
  tx: Tx,
  tenantId: string,
  courseId: string,
  userId: string,
  source: "registration" | "purchase",
) {
  await tx`
    insert into course_enrollments (tenant_id, course_id, user_id, source) values (${tenantId}, ${courseId}, ${userId}, ${source})
    on conflict (course_id, user_id) do update set status = 'active', source = case when ${source} = 'purchase' then 'purchase' else course_enrollments.source end
  `;
}

/** Whether any scheduled date of the session's series has no place left for the person. */
async function seriesFull(tx: Tx, s: live.SessionRecord, userId: string) {
  let full = false;
  for (const d of await live.seriesSessions(tx, s)) {
    if (d.status === "scheduled" && d.capacity !== null && (await live.placesTaken(tx, d.id, userId)) >= d.capacity)
      full = true;
  }
  return full;
}

/**
 * The place a paid order gives in its live session (and its series), or the waitlist where the
 * series filled up meanwhile; null for a session that no longer exists.
 */
async function placeInSession(tx: Tx, o: PaidOrder, userId: string, sessionId: string) {
  const s = await live.getSession(tx, sessionId);
  if (!s) return null;
  await lockLive(tx, o.tenantId);
  // A provider may deliver a paid event after an earlier terminal event.
  // Honour the payment without overbooking or asking the learner to pay twice.
  if (
    s.waitlistEnabled &&
    s.status === "scheduled" &&
    s.scheduledStart.getTime() > Date.now() &&
    (await seriesFull(tx, s, userId))
  ) {
    await joinWaitlist(tx, s, userId, "invite");
    await audit(tx, {
      tenantId: o.tenantId,
      actorId: userId,
      action: "live.paid_waitlist",
      target: o.id,
      details: { sessionId: s.id },
    });
    return "waitlist" as const;
  }
  await live.register(tx, { s, userId, source: "purchase", paid: true });
  await completeWaitlistBooking(tx, s, userId);
  await reconcileWaitlist(tx, s);
  return s;
}

/**
 * Gives the buyer what they paid for (or got with a voucher for all of it): the course, the place
 * in the live session, the mentoring appointments. Returns what to confirm after the transaction
 * (the purchase, and a live session's registration), or null when there is nothing to confirm.
 */
export async function fulfil(tx: Tx, o: PaidOrder, action = "order.paid"): Promise<Confirm | null> {
  let session: live.SessionRecord | null = null;
  if (o.userId && o.courseId) await enroll(tx, o.tenantId, o.courseId, o.userId, "purchase");
  // A mentoring package: its appointments go to the buyer's workspace with the mentor.
  if (o.userId && o.mentoringPackageId) await grantPackage(tx, o.tenantId, o.mentoringPackageId, o.userId, o.id);
  if (o.userId && o.liveSessionId) {
    const placed = await placeInSession(tx, o, o.userId, o.liveSessionId);
    if (placed === "waitlist") return null;
    session = placed;
  }
  await audit(tx, { tenantId: o.tenantId, actorId: o.userId, action, target: `order:${o.id}`, details: orderItem(o) });
  return o.userId ? { tenantId: o.tenantId, orderId: o.id, userId: o.userId, session } : null;
}

/** Takes back what an order gave (a full refund, an invoice cancelled after access on booking). */
export async function revoke(tx: Tx, o: PaidOrder) {
  if (o.mentoringPackageId) await refundPackage(tx, o.id);
  if (o.userId && o.courseId)
    await tx`update course_enrollments set status = 'revoked' where course_id = ${o.courseId} and user_id = ${o.userId} and source = 'purchase'`;
  if (o.userId && o.liveSessionId) {
    await lockLive(tx, o.tenantId);
    // A series was paid once for all its dates.
    await tx`
      update live_registrations set status = 'cancelled', cancelled_at = now()
      where user_id = ${o.userId} and source = 'purchase' and status = 'active'
        and session_id in (
          select x.id from live_sessions s join live_sessions x on x.id = s.id or (s.series_id is not null and x.series_id = s.series_id)
          where s.id = ${o.liveSessionId}
        )
    `;
    const s = await live.getSession(tx, o.liveSessionId);
    if (s) await leaveWaitlist(tx, s, o.userId, true);
  }
}

/** What sending the confirmations needs. */
export interface ConfirmDeps {
  sql: Sql;
  config: Config;
  mailer: Mailer;
  log: FastifyBaseLogger;
}

/**
 * After an order gave access: the purchase confirmation with the waiver (ADR 0254), and for a
 * live session the registration with the calendar entry.
 */
export async function confirmPaid(d: ConfirmDeps, c: Confirm) {
  await confirmOrder({ sql: d.sql, config: d.config, mailer: d.mailer }, c).catch((err: unknown) =>
    d.log.error({ err, order: c.orderId }, "purchase confirmation failed"),
  );
  const { tenantId, session, userId } = c;
  if (!session) return;
  try {
    const [u] = await withTenant(d.sql, { tenantId }, (tx) => registrantOf(tx, userId));
    const dates = await withTenant(d.sql, { tenantId }, async (tx) =>
      (await live.seriesSessions(tx, session)).filter((s) => s.status === "scheduled" || s.status === "live"),
    );
    if (u)
      await sendRegistrationMail(d.mailer, d.config.webUrl, {
        person: u,
        session,
        organisation: u.organisation,
        timeZone: null,
        dates,
      });
  } catch (err) {
    d.log.error({ err }, "registration mail failed");
  }
}
