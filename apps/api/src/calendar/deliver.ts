import type { Mail } from "../mail/mailer.js";
import { addressOf, invitation, type CalendarEvent } from "./ics.js";
import { configureOutlook, placeInOutlook, type OutlookDeps } from "./outlook.js";

/** Invitations name the academy's own sender as organiser. */
let organizer = { email: "no-reply@academy.invalid", name: "Academy" };

/** Called once by the services: Outlook access and the organiser of invitations. */
export function configureCalendar(deps: OutlookDeps): void {
  configureOutlook(deps);
  const from = deps.config.mail.from ?? "";
  const name = from.match(/^\s*"?([^"<]*?)"?\s*</)?.[1]?.trim();
  organizer = { email: addressOf(from) || organizer.email, name: name || "Academy" };
}

/**
 * The calendar part of a mail about appointments (ADR 0091): where the organisation writes to
 * Outlook, the entries go straight there; the rest travel as an invitation that calendars update
 * by UID. `fresh` for a new booking, false for a change or cancellation.
 */
export async function appointmentCalendar(
  tenantId: string,
  person: { id?: string; email: string; name: string },
  events: CalendarEvent[],
  { fresh }: { fresh: boolean },
): Promise<{ attachments: NonNullable<Mail["attachments"]>; inOutlook: boolean }> {
  const done = person.id
    ? await placeInOutlook(tenantId, person.id, events, { fresh }).catch(() => new Set<string>())
    : new Set<string>();
  const rest = events.filter((e) => !done.has(e.uid));
  if (!rest.length) return { attachments: [], inOutlook: true };
  const cancelled = rest.every((e) => e.cancelled);
  return {
    attachments: [
      invitation(rest, cancelled ? "CANCEL" : "REQUEST", organizer, { email: person.email, name: person.name }),
    ],
    inOutlook: false,
  };
}
