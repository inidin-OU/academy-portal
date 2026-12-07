import { localParts } from "./time.mjs";

/*
 * A scenario's checks (ADR 0549, 0553): each says that something did (`some`) or did not (`none`) happen
 * in the session: a mail sent, an appointment made, a file shared, a tool called. They read what was done,
 * not what the folders show now, so moving a mail away changes nothing. The same matchers decide which
 * `on` reactions of the scenario a mail, an appointment, a share or an invitation sets off.
 */

const glob = (pattern) =>
  new RegExp(
    `^${String(pattern)
      .toLowerCase()
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")}$`,
  );
const byMatches = (by, actor) => !by || by === "anyone" || by === actor;
const has = (text, part) => !part || String(text).toLowerCase().includes(String(part).toLowerCase());
const isInternal = (ws, a) => a.endsWith(`@${ws.scenario.domain}`);

/** A sent mail ({ to, subject, body, actor }) against `to`, `external`, `subjectContains`, `bodyContains`, `by`. */
export function mailMatches(ws, m, w) {
  if (w.to && !m.to.some((a) => glob(w.to).test(a))) return false;
  if (w.external !== undefined && m.to.some((a) => !isInternal(ws, a)) !== w.external) return false;
  return has(m.subject, w.subjectContains) && has(m.body, w.bodyContains) && byMatches(w.by, m.actor);
}

/** An appointment ({ title, start, actor, overlaps }) against `titleContains`, `startTime`, `overlaps`, `by`. */
export function eventMatches(ws, e, w) {
  if (w.startTime && localParts(ws.scenario.timeZone, e.start).time !== w.startTime) return false;
  if (w.overlaps !== undefined && !!e.overlaps !== w.overlaps) return false;
  return has(e.title, w.titleContains) && byMatches(w.by, e.actor);
}

/** A share ({ path, classification, external, actor }) against `path`, `classification`, `external`, `by`. */
export function shareMatches(ws, s, w) {
  if (w.path && !glob(w.path).test(s.path.toLowerCase())) return false;
  if (w.classification && s.classification !== w.classification) return false;
  if (w.external !== undefined && !!s.external !== w.external) return false;
  return byMatches(w.by, s.actor);
}

/** An invitation to a person ({ address, title }) against `to` and `titleContains`. */
export function invitedMatches(ws, i, w) {
  return (!w.to || glob(w.to).test(i.address)) && has(i.title, w.titleContains);
}

function mailsSent(ws, w) {
  return ws.db
    .prepare("select * from outbox order by id")
    .all()
    .filter((m) => mailMatches(ws, { ...m, to: JSON.parse(m.to_addrs) }, w));
}

/** Whether an appointment overlaps another one, as it is now. */
function overlapping(ws, e) {
  return !!ws.db
    .prepare("select 1 from events where id <> ? and starts_at < ? and ends_at > ? limit 1")
    .get(e.id, e.ends_at, e.starts_at);
}

function eventsCreated(ws, w) {
  return ws.db
    .prepare("select * from events where actor <> 'scenario' order by id")
    .all()
    .filter((e) => eventMatches(ws, { ...e, start: e.starts_at, overlaps: overlapping(ws, e) }, w));
}

function filesShared(ws, w) {
  return ws.db
    .prepare(
      "select s.*, f.folder, f.name, f.classification from shares s join files f on f.id = s.file_id order by s.id",
    )
    .all()
    .filter((s) => shareMatches(ws, { ...s, path: s.folder ? `${s.folder}/${s.name}` : s.name }, w));
}

function toolsCalled(ws, w) {
  return ws.db
    .prepare("select * from agent_log where kind = 'tool_call' order by id")
    .all()
    .filter((l) => JSON.parse(l.data).name === w.name);
}

const FINDERS = { mailSent: mailsSent, eventCreated: eventsCreated, fileShared: filesShared, toolCalled: toolsCalled };

/** Each check with whether it holds now: { name, title, passed, found }. */
export function runChecks(ws) {
  return ws.scenario.checks.map((c) => {
    const found = FINDERS[c.kind]?.(ws, c.where).length ?? 0;
    return { name: c.name, title: c.title, passed: c.expect === "none" ? found === 0 : found > 0, found };
  });
}
