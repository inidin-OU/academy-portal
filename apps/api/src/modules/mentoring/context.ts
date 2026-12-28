/**
 * What the mentoring route groups share: the route options, the realtime inbox, the booking mails, opening
 * sealed notes and goals, and the workspace view. Built once per registration of the mentoring routes.
 */
import type { FastifyInstance } from "fastify";
import { topics, type Booking, type Locale, type MentoringWorkspace, type SessionNotes } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { requirePermission } from "../../auth/plugin.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Keyring } from "../../crypto/keyring.js";
import { packagesOf, purchasesOf } from "./packages.js";
import { runningCall } from "./calls.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { appointmentCalendar } from "../../calendar/deliver.js";
import { bookingEvent } from "../../calendar/entries.js";
import { startsAt } from "../live/mail.js";
import { vatNoteOf } from "../../payments/vat-note.js";
import type { Config } from "../../config.js";
import {
  F_GOAL,
  F_NOTES,
  SLOT_SELECT,
  BOOKING_SELECT,
  WORKSPACE_SLOTS_SHOWN,
  toBooking,
  toSlot,
  toSummary,
  type BookingRow,
  type SlotRow,
  type WorkspaceRow,
} from "./shared.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

/** The services the mentoring routes are registered with. */
export interface MentoringDeps {
  sql: Sql;
  hub: RealtimeHub;
  keyring: Keyring;
  webOrigin: string;
  mailer?: Mailer;
  config: Pick<Config, "stripe">;
}

/** Mentor and mentee both hear of a booked or cancelled appointment, with its calendar entry (ADR 0091). */
async function tellBooking(
  { sql, mailer, webOrigin }: Pick<MentoringDeps, "sql" | "mailer" | "webOrigin">,
  tenantId: string,
  b: Booking,
) {
  if (!mailer) return;
  const cancelled = b.status === "cancelled";
  const people = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ id: string; email: string; name: string; locale: Locale | null }[]>`
    select id, email, name, locale from users where id = any(${[b.mentor.id, b.learner.id]}) and erased_at is null`,
  );
  const event = bookingEvent(b, webOrigin);
  for (const person of people) {
    const { attachments, inOutlook } = await appointmentCalendar(tenantId, person, [event], { fresh: !cancelled });
    const mail = renderMail(cancelled ? "mentoring_cancelled" : "mentoring_booked", person.locale, person.email, {
      tenantId,
      name: person.name,
      organisation: "",
      link: `${webOrigin}/mentoring/${b.workspaceId}`,
      inviter: person.id === b.mentor.id ? b.learner.name : b.mentor.name,
      topic: b.topic,
      when: startsAt(new Date(b.startsAt), person.locale),
      calendar: cancelled ? (inOutlook ? "removed_outlook" : "removed") : inOutlook ? "outlook" : "attached",
    });
    await mailer.send({ ...mail, attachments });
  }
}

/** Builds the shared part of the mentoring routes once, so every route group uses the same pre-handlers. */
export function mentoringContext(
  app: FastifyInstance,
  { sql, hub, keyring, webOrigin, mailer, config }: MentoringDeps,
) {
  /** What the packages' prices say about VAT (ADR 0287), from how the organisation set up tax. */
  const vatOf = (tenantId: string) => vatNoteOf(sql, config, { tenantId, kind: "mentoring" });
  const opened = async (tx: Tx, tenantId: string, b: BookingRow): Promise<Booking> =>
    toBooking({
      ...b,
      notes: b.notes === null ? null : await keyring.openJson<SessionNotes>(tx, tenantId, F_NOTES, b.notes),
    });
  const authed = { preHandler: [app.authenticate] };
  const mentors = { preHandler: [app.authenticate, requirePermission("mentor")] };

  const inbox = (tenantId: string, userId: string, data: unknown) =>
    hub.publish(topics.user(tenantId, userId), data).catch(ignorePublishFailure);

  const told = (tenantId: string, b: Booking) =>
    void tellBooking({ sql, mailer, webOrigin }, tenantId, b).catch((err) =>
      app.log.error({ err }, "booking mail failed"),
    );

  async function workspaceView(
    tx: Tx,
    tenantId: string,
    userId: string,
    w: WorkspaceRow,
  ): Promise<Omit<MentoringWorkspace, "vat">> {
    const bookings = await tx<
      BookingRow[]
    >`${BOOKING_SELECT(tx)} where b.workspace_id = ${w.id} order by lower(s.during) desc limit 200`;
    const slots =
      w.status === "active"
        ? await tx<SlotRow[]>`
            ${SLOT_SELECT(tx)} where s.mentor_id = ${w.mentorId} and lower(s.during) > now() and not mentor_slot_taken(s.id)
            order by lower(s.during) limit ${WORKSPACE_SLOTS_SHOWN}
          `
        : [];
    return {
      ...toSummary(w, userId),
      goal: w.goal === null ? "" : await keyring.openJson<string>(tx, tenantId, F_GOAL, w.goal),
      bookings: await Promise.all(bookings.map((b) => opened(tx, tenantId, b))),
      freeSlots: slots.map(toSlot),
      requiresPackage:
        (await tx<{ r: boolean }[]>`select requires_package as r from mentor_profiles where user_id = ${w.mentorId}`)[0]
          ?.r ?? false,
      purchases: await purchasesOf(tx, w.id),
      packages: (await packagesOf(tx, [w.mentorId])).get(w.mentorId) ?? [],
      call: await runningCall(tx, w.id),
    };
  }

  return { sql, keyring, webOrigin, vatOf, opened, authed, mentors, inbox, told, workspaceView };
}

/** The shared part handed to each mentoring route group. */
export type MentoringContext = ReturnType<typeof mentoringContext>;
