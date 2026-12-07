/**
 * The booking routes: book a mentor, list one's bookings, cancel, write session notes and fetch the calendar file.
 * Mentor and learner reach a booking; anyone else gets 404.
 */
import type { FastifyInstance } from "fastify";
import { BookSlotRequest, SessionNotesRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, forbidden, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { bookingEvent } from "../../calendar/entries.js";
import { calendarIcs } from "../../calendar/ics.js";
import { returnCredit } from "./packages.js";
import { book, booking } from "./book.js";
import type { MentoringContext } from "./context.js";
import { BOOKING_SELECT, F_NOTES, IdParams, ownBooking, scoped, toBooking, type BookingRow } from "./shared.js";

/** Registers the /v1/bookings routes. */
export function registerBookings(
  app: FastifyInstance,
  { sql, keyring, webOrigin, opened, authed, inbox, told }: MentoringContext,
) {
  /** Books a mentor: the first booking with someone opens the two people's workspace, later ones continue it. */
  app.post("/v1/bookings", authed, async (req, reply) => {
    const body = parseBody(BookSlotRequest, req.body);
    const user = req.user;
    const result = await booking(() =>
      withTenant(sql, scoped(user), (tx) =>
        book(tx, user.tid, { slotId: body.slotId, topic: body.topic, menteeId: user.sub, menteeName: user.name }),
      ),
    );
    await inbox(user.tid, result.mentor.id, { kind: "booking", booking: result });
    told(user.tid, result);
    return reply.status(201).send({ booking: result });
  });

  app.get("/v1/bookings", authed, async (req) => {
    const user = req.user;
    const bookings = await withTenant(sql, scoped(user), async (tx) => {
      const rows = await tx<BookingRow[]>`
        ${BOOKING_SELECT(tx)}
        where b.learner_id = ${user.sub} or b.mentor_id = ${user.sub}
        order by lower(s.during) desc
        limit 100
      `;
      return Promise.all(rows.map((r) => opened(tx, user.tid, r)));
    });
    return { bookings };
  });

  app.post("/v1/bookings/:id/cancel", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const booking = await withTenant(sql, scoped(user), async (tx) => {
      const row = await ownBooking(tx, user.sub, id);
      if (row.status !== "booked") throw new HttpError(409, "not_booked", `this booking is already ${row.status}`);
      const [{ purchaseId }] =
        (await tx`update bookings set status = 'cancelled', cancelled_at = now() where id = ${id} returning purchase_id`) as unknown as [
          { purchaseId: string | null },
        ];
      await returnCredit(tx, purchaseId);
      await tx`update live_sessions set status = 'ended', ended_at = now() where id = ${row.liveSessionId} and status = 'scheduled'`;
      await appendEvent(
        tx,
        user.tid,
        "mentoring.cancelled",
        { bookingId: id, mentorId: row.mentorId, learnerId: row.learnerId },
        `bookings/${id}`,
      );
      return toBooking({ ...row, status: "cancelled" });
    });
    const other = booking.mentor.id === user.sub ? booking.learner.id : booking.mentor.id;
    await inbox(user.tid, other, { kind: "booking", booking });
    told(user.tid, booking);
    return { booking };
  });

  /** Structured session notes (goals, discussed, action items), written by the mentor and shared with the learner. */
  app.put("/v1/bookings/:id/notes", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const notes = parseBody(SessionNotesRequest, req.body);
    const user = req.user;
    const booking = await withTenant(sql, scoped(user), async (tx) => {
      const row = await ownBooking(tx, user.sub, id);
      if (row.mentorId !== user.sub) throw forbidden();
      if (row.status === "cancelled") throw new HttpError(409, "cancelled", "this booking was cancelled");
      await tx`update bookings set notes = ${tx.json(await keyring.sealJson(tx, user.tid, F_NOTES, notes))}, status = 'completed' where id = ${id}`;
      return toBooking({ ...row, notes, status: "completed" });
    });
    await inbox(user.tid, booking.learner.id, { kind: "booking", booking });
    return { booking };
  });

  app.get("/v1/bookings/:id/ics", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const row = await withTenant(sql, scoped(user), (tx) => ownBooking(tx, user.sub, id));
    return reply
      .header("content-type", "text/calendar; charset=utf-8")
      .header("content-disposition", `attachment; filename="mentoring-${id.slice(0, 8)}.ics"`)
      .send(calendarIcs([bookingEvent(toBooking(row), webOrigin)], { method: "PUBLISH" }));
  });
}
