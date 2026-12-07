import { nowIso } from "./db.mjs";
import { eventMatches, invitedMatches, mailMatches, shareMatches } from "./checks.mjs";

/*
 * A scenario's reactions (ADR 0553): an event with `on` fires when the learner or the assistant does
 * what it names (a mail sent, an appointment made, a file shared, a person invited), after its `delay`
 * in seconds, once unless it says `repeat: true`. What the scenario does itself sets nothing off, so a
 * reaction can't start another. Waiting reactions are kept in the table `scheduled` and come with the
 * clock's next tick (every 5 seconds), also after the app was restarted.
 */

const MATCH = { mailSent: mailMatches, eventCreated: eventMatches, fileShared: shareMatches, invited: invitedMatches };

/** The workplace's hooks: the mail, calendar and file code call them after a change. */
export function attachReactions(wp) {
  wp.onMailSent = (m) =>
    react(wp, "mailSent", {
      to: [...m.to, ...m.cc],
      subject: m.subject,
      body: m.body,
      actor: m.actor,
      vars: { subject: m.subject, to: [...m.to, ...m.cc].join(", ") },
    });
  wp.onEventCreated = (e) => react(wp, "eventCreated", { ...e, vars: { title: e.title } });
  wp.onFileShared = (s) =>
    react(wp, "fileShared", {
      path: s.file.path,
      classification: s.file.classification,
      external: s.external,
      actor: s.actor,
      vars: { title: s.file.path, to: s.address },
    });
  wp.onInvited = (i) =>
    react(wp, "invited", {
      address: i.address,
      title: i.event.title,
      actor: i.actor,
      eventId: i.event.id,
      vars: { title: i.event.title, to: i.address },
    });
}

function react(wp, kind, payload) {
  if (!wp.scenario || payload.actor === "scenario") return;
  const done = wp.fired();
  for (const e of wp.scenario.events) {
    const where = e.on?.[kind];
    if (!where || (!e.repeat && done.has(e.name)) || !MATCH[kind](wp, payload, where)) continue;
    const due = new Date(Date.now() + (e.delay ?? 0) * 1000).toISOString();
    const { vars, eventId, address, title } = payload;
    wp.db
      .prepare("insert into scheduled (name, due_at, payload) values (?, ?, ?)")
      .run(e.name, due, JSON.stringify({ vars, eventId, address, title }));
    // Counted as fired from now: a second mail doesn't set it off again while it waits.
    wp.db
      .prepare("insert into fired (name, at) values (?, ?) on conflict (name) do update set at = excluded.at")
      .run(e.name, nowIso());
    done.add(e.name);
  }
  fireScheduled(wp);
}

/** The reactions whose time has come. */
export function fireScheduled(wp, now = new Date()) {
  const due = wp.db.prepare("select * from scheduled where due_at <= ? order by id").all(now.toISOString());
  return due.map((r) => {
    wp.db.prepare("delete from scheduled where id = ?").run(r.id);
    return wp.fire(r.name, JSON.parse(r.payload));
  });
}

/** `{subject}`, `{title}` and `{to}` in a reaction's mail, filled from what set it off. */
export function fill(text, vars = {}) {
  return String(text ?? "").replace(/\{(subject|title|to)\}/g, (m, k) => vars[k] ?? m);
}
