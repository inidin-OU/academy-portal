/**
 * Booking a mentor's slot: the live room, the booking, the package credit and the event, in one transaction.
 * Both the booking route and the workspace's booking route use it.
 */
import { isUniqueViolation, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { workspaceFor } from "./access.js";
import { takeCredit } from "./packages.js";
import { BOOKING_SELECT, toBooking, type BookingRow, type SlotRow } from "./shared.js";

/**
 * Books a free slot of a mentor for a mentee: an invite-only live room hosted by the mentor, in the
 * two people's workspace (`workspaceId`, or their active one, created on the first booking).
 */
export async function book(
  tx: Tx,
  tenantId: string,
  input: {
    slotId: string;
    topic: string;
    menteeId: string;
    menteeName: string;
    workspaceId?: string;
    mentorId?: string;
  },
) {
  const [slot] = await tx<(SlotRow & { mentorName: string; active: boolean; requiresPackage: boolean })[]>`
    select s.id, s.mentor_id, lower(s.during) as starts_at, upper(s.during) as ends_at, false as booked,
           u.name as mentor_name, coalesce(p.active, false) as active, coalesce(p.requires_package, false) as requires_package
    from mentor_slots s join users u on u.id = s.mentor_id left join mentor_profiles p on p.user_id = s.mentor_id
    where s.id = ${input.slotId}
  `;
  if (!slot || !slot.active || (input.mentorId && slot.mentorId !== input.mentorId)) throw notFound("slot");
  if (slot.mentorId === input.menteeId) throw new HttpError(400, "own_slot", "you cannot book yourself");
  if (slot.startsAt.getTime() < Date.now()) throw new HttpError(409, "slot_past", "that slot has already started");
  const workspaceId = input.workspaceId ?? (await workspaceFor(tx, tenantId, slot.mentorId, input.menteeId));
  // A mentor who asks for a package: each appointment takes one from it.
  const purchaseId = slot.requiresPackage ? await takeCredit(tx, workspaceId) : null;
  if (slot.requiresPackage && !purchaseId)
    throw new HttpError(402, "package_required", "book a package of this mentor first");
  const [session] = await tx<{ id: string }[]>`
    insert into live_sessions (tenant_id, title, description, scheduled_start, host_id, invitees, mentoring_workspace_id, recording_mode)
    values (${tenantId}, ${`Mentoring: ${input.menteeName} with ${slot.mentorName}`}, ${input.topic}, ${slot.startsAt}, ${slot.mentorId},
            ${tx.array([input.menteeId])}::uuid[], ${workspaceId}, 'off')
    returning id
  `;
  const [b] = await tx<{ id: string }[]>`
    insert into bookings (tenant_id, slot_id, mentor_id, learner_id, topic, live_session_id, workspace_id, purchase_id)
    values (${tenantId}, ${slot.id}, ${slot.mentorId}, ${input.menteeId}, ${input.topic}, ${session!.id}, ${workspaceId}, ${purchaseId})
    returning id
  `;
  await tx`update mentoring_workspaces set updated_at = now() where id = ${workspaceId}`;
  await appendEvent(
    tx,
    tenantId,
    "mentoring.booked",
    {
      bookingId: b!.id,
      mentorId: slot.mentorId,
      learnerId: input.menteeId,
      workspaceId,
      startsAt: slot.startsAt.toISOString(),
      liveSessionId: session!.id,
    },
    `bookings/${b!.id}`,
  );
  const [row] = await tx<BookingRow[]>`${BOOKING_SELECT(tx)} where b.id = ${b!.id}`;
  return toBooking(row!);
}

/** Two people racing for one slot: exactly one gets it. */
export async function booking<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, "slot_taken", "someone just booked that slot");
    throw err;
  }
}
