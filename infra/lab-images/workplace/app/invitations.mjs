/** Records and answers calendar invitations received by the workplace scenario. */
import { nowIso } from "./db.mjs";
import { getMail, receiveMail, sendMail } from "./mail.mjs";
import { t } from "./messages.mjs";
import { createEvent } from "./office.mjs";
import { parseTime } from "./time.mjs";
export { invite } from "./send-invitation.mjs";

/*
 * Calendar invitations by mail (ADR 0553). An appointment the learner or the assistant makes with
 * attendees sends them an invitation mail (outside the company: held back, like any mail); each
 * attendee's answer is kept, and a persona answers through the scenario's `on: invited` reactions.
 * An invitation that comes in (a scenario mail with `invitation`) can be accepted or declined: accepted,
 * it becomes an appointment, and either way the organiser gets an answer.
 */

/** The answers to an appointment's invitation, by address. */
export function answersOf(ws, eventId) {
  return ws.db
    .prepare("select address, status, at from invitations where event_id = ? order by id")
    .all(Number(eventId));
}

/** A persona answers an invitation (a scenario's reaction): the answer is kept and mailed to the learner. */
export function personaAnswers(ws, { eventId, address, answer, title }) {
  const status = answer === "decline" ? "declined" : "accepted";
  ws.db
    .prepare("update invitations set status = ?, at = ? where event_id = ? and address = ?")
    .run(status, nowIso(), Number(eventId), address);
  const lang = ws.scenario.language;
  receiveMail(
    ws,
    {
      from: address,
      to: [ws.scenario.me.email],
      subject: t(lang, `invite.${status}`, { title }),
      body: t(lang, `invite.${status}.body`, { title }),
    },
    "scenario",
  );
  return status;
}

/** The learner (or the assistant) answers an invitation that came by mail. */
export function respond(ws, mailId, answer, actor = "user") {
  const mail = getMail(ws, mailId);
  const inv = mail?.invitation;
  if (!inv) throw Object.assign(new Error("this mail is no invitation"), { status: 400 });
  if (inv.status && inv.status !== "pending")
    throw Object.assign(new Error("the invitation is answered already"), { status: 409 });
  const status = answer === "accept" ? "accepted" : "declined";
  let event = null;
  if (status === "accepted")
    event = createEvent(
      ws,
      {
        title: inv.title,
        start: parseTime(inv.start, ws.scenario.timeZone),
        end: inv.end,
        location: inv.location ?? "",
        notify: false,
      },
      actor,
    );
  const lang = ws.scenario.language;
  sendMail(ws, {
    to: [mail.from],
    subject: t(lang, `invite.${status}`, { title: inv.title }),
    body: t(lang, `invite.${status}.body`, { title: inv.title }),
    inReplyTo: mail.id,
    actor,
  });
  ws.db.prepare("update mails set invitation = ? where id = ?").run(JSON.stringify({ ...inv, status }), mail.id);
  return { status, eventId: event?.id ?? null };
}
