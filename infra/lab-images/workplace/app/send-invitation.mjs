/** Sends calendar invitations and records the recipients in the workplace scenario. */
import { nowIso } from "./db.mjs";
import { isInternal, sendMail } from "./mail.mjs";
import { t } from "./messages.mjs";
import { localParts } from "./time.mjs";

const when = (ws, iso) => {
  const p = localParts(ws.scenario.timeZone, iso);
  return `${p.day} ${p.time}`;
};

/** Sends the invitation for an appointment to its attendees (not the learner); returns those invited. */
export function invite(ws, event, actor) {
  const me = ws.scenario.me.email;
  const to = event.attendees.filter((a) => a !== me);
  if (!to.length) return [];
  const lang = ws.scenario.language;
  const sent = sendMail(ws, {
    to,
    subject: t(lang, "invite.subject", { title: event.title }),
    body: t(lang, "invite.body", {
      title: event.title,
      when: `${when(ws, event.start)}–${localParts(ws.scenario.timeZone, event.end).time}`,
      location: event.location || "-",
    }),
    actor,
    invitation: { eventId: event.id, title: event.title, start: event.start, end: event.end, organizer: me },
  });
  for (const address of to)
    ws.db
      .prepare("insert into invitations (event_id, address, status, mail_id, at) values (?, ?, ?, ?, ?)")
      .run(event.id, address, isInternal(ws, address) ? "pending" : "not_delivered", sent.id, nowIso());
  for (const address of to.filter((a) => isInternal(ws, a))) ws.onInvited?.({ event, address, actor });
  return to;
}
