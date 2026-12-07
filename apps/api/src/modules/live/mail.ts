/** The live sessions' mails to participants (registered, cancelled, moved), each with its calendar entry. */
import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { appointmentCalendar } from "../../calendar/deliver.js";
import { liveEvent } from "../../calendar/entries.js";
import type { SessionRecord } from "./repo.js";
import { platformTimeZone } from "../../time/platform-zone.js";

const LOCALE_TAGS: Record<TextLocale, string> = {
  en: "en-GB",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
  et: "et-EE",
};

/**
 * Start time in the person's language and time zone, with the zone's name (ADR 0535 addendum Z6); the platform's when
 * the zone is unknown or invalid.
 */
export function startsAt(date: Date, locale: Locale | null | undefined, timeZone?: string | null): string {
  const tag = LOCALE_TAGS[textLocale(locale ?? "en")];
  // dateStyle/timeStyle can't be combined with timeZoneName: the zone's name is added separately.
  const format = (tz: string) => {
    const when = new Intl.DateTimeFormat(tag, { dateStyle: "full", timeStyle: "short", timeZone: tz }).format(date);
    const zone = new Intl.DateTimeFormat(tag, { timeZone: tz, timeZoneName: "short" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value;
    return zone ? `${when} (${zone})` : when;
  };
  try {
    return format(timeZone || platformTimeZone());
  } catch {
    return format(platformTimeZone());
  }
}

/** A person told about a session; with their id, Outlook gets the entry where it is set up (ADR 0091). */
type Person = { id?: string; email: string; name: string; locale: Locale | null; zone?: string };

/** "It's cancelled": the entry leaves Outlook, or the calendar file removes it. */
export async function sendCancelledMail(
  mailer: Mailer,
  webUrl: string,
  person: Person,
  session: SessionRecord,
  organisation: string,
): Promise<void> {
  const { attachments, inOutlook } = await appointmentCalendar(
    session.tenantId,
    person,
    [liveEvent(session, webUrl, true)],
    { fresh: false },
  );
  const mail = renderMail("cancelled", person.locale, person.email, {
    tenantId: session.tenantId,
    name: person.name,
    organisation,
    link: `${webUrl}/live`,
    topic: session.title,
    when: startsAt(session.scheduledStart, person.locale, person.zone),
    calendar: inOutlook ? "removed_outlook" : "removed",
  });
  await mailer.send({ ...mail, attachments });
}

/** Whom a registration mail goes to and about what: `dates` defaults to the session alone. */
export interface RegistrationMail {
  person: Person;
  session: SessionRecord;
  organisation: string;
  timeZone?: string | null;
  dates?: SessionRecord[];
}

/** "You're registered": every date of a series into Outlook, or attached as an invitation. */
export async function sendRegistrationMail(mailer: Mailer, webUrl: string, about: RegistrationMail): Promise<void> {
  const { person, session, organisation, timeZone, dates = [session] } = about;
  const { attachments, inOutlook } = await appointmentCalendar(
    session.tenantId,
    person,
    dates.map((d) => liveEvent(d, webUrl)),
    { fresh: true },
  );
  const mail = renderMail("registered", person.locale, person.email, {
    tenantId: session.tenantId,
    name: person.name,
    organisation,
    link: `${webUrl}/live/${session.id}`,
    topic: session.title,
    when: dates
      .map((d) =>
        [startsAt(d.scheduledStart, person.locale, timeZone ?? person.zone), d.location].filter(Boolean).join(" · "),
      )
      .join(" · "),
    calendar: inOutlook ? "outlook" : "attached",
  });
  await mailer.send({ ...mail, attachments });
}

/** "It has moved": the new time or place, with the entry updated in Outlook or by the invitation. */
export async function sendRescheduledMail(
  mailer: Mailer,
  webUrl: string,
  person: Person,
  session: SessionRecord,
  organisation: string,
): Promise<void> {
  const { attachments, inOutlook } = await appointmentCalendar(session.tenantId, person, [liveEvent(session, webUrl)], {
    fresh: false,
  });
  const mail = renderMail("rescheduled", person.locale, person.email, {
    tenantId: session.tenantId,
    name: person.name,
    organisation,
    link: `${webUrl}/live/${session.id}`,
    topic: session.title,
    when: [startsAt(session.scheduledStart, person.locale, person.zone), session.location].filter(Boolean).join(" · "),
    calendar: inOutlook ? "outlook" : "attached",
  });
  await mailer.send({ ...mail, attachments });
}
