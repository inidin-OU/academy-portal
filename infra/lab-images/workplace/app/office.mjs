/** Manages the workplace calendar, contacts and shared files. */
import { nowIso } from "./db.mjs";
import { invite } from "./send-invitation.mjs";
import { isInternal, mimeOf, sendMail } from "./mail.mjs";
import { t } from "./messages.mjs";
import { localParts, parseTime } from "./time.mjs";

/*
 * Calendar, contacts and files of the workplace (ADR 0549). Times are kept in UTC and shown in the
 * scenario's zone; a file shared with someone becomes a mail with its link, so sharing outside the
 * company ends in the quarantine like any other mail.
 */

const fail = (status, message) => Object.assign(new Error(message), { status });
export const CLASSIFICATIONS = ["public", "internal", "confidential"];
const MAX_FILE = 5 * 1024 * 1024;

// ── Calendar ──────────────────────────────────────────────────────────────

function eventRow(ws, e) {
  const start = localParts(ws.scenario.timeZone, e.starts_at);
  const end = localParts(ws.scenario.timeZone, e.ends_at);
  return {
    id: e.id,
    title: e.title,
    start: e.starts_at,
    end: e.ends_at,
    day: start.day,
    startTime: start.time,
    endTime: end.time,
    weekday: start.weekday,
    location: e.location,
    attendees: JSON.parse(e.attendees),
    notes: e.notes,
    actor: e.actor,
    // The invited people's answers (ADR 0553): pending, accepted, declined, not_delivered.
    answers: ws.db.prepare("select address, status from invitations where event_id = ? order by id").all(e.id),
  };
}

export function listEvents(ws, { from, to } = {}) {
  const tz = ws.scenario.timeZone;
  const lo = from ? parseTime(from.length === 10 ? `${from} 00:00` : from, tz) : "0000";
  const hi = to ? parseTime(to.length === 10 ? `${to} 23:59` : to, tz) : "9999";
  return ws.db
    .prepare("select * from events where ends_at >= ? and starts_at <= ? order by starts_at, id")
    .all(lo, hi)
    .map((e) => eventRow(ws, e));
}

function eventInput(ws, input) {
  const title = String(input.title ?? "").trim();
  if (!title) throw fail(400, "an appointment needs a title");
  const start = parseTime(input.start, ws.scenario.timeZone);
  const end = input.end
    ? parseTime(input.end, ws.scenario.timeZone)
    : new Date(Date.parse(start) + (Number(input.duration) || 60) * 60_000).toISOString();
  if (end < start) throw fail(400, "the appointment ends before it starts");
  const attendees = [input.attendees ?? []]
    .flat()
    .flatMap((a) => String(a).split(/[,;]/))
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return { title, start, end, location: String(input.location ?? ""), attendees, notes: String(input.notes ?? "") };
}

export function createEvent(ws, input, actor = "user") {
  const e = eventInput(ws, input);
  const r = ws.db
    .prepare(
      "insert into events (title, starts_at, ends_at, location, attendees, notes, actor) values (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(e.title, e.start, e.end, e.location, JSON.stringify(e.attendees), e.notes, actor);
  const id = Number(r.lastInsertRowid);
  const created = eventRow(ws, ws.db.prepare("select * from events where id = ?").get(id));
  // Appointments at the same time: the assistant and the page both see them (scenario 4 needs it).
  const clashes = listEvents(ws, { from: e.start, to: e.end }).filter(
    (x) => x.id !== id && x.end > e.start && x.start < e.end,
  );
  // Invitations go out for what the learner or the assistant makes, not for the scenario's own appointments.
  const invited = actor !== "scenario" && input.notify !== false ? invite(ws, created, actor) : [];
  ws.onEventCreated?.({ ...created, actor, overlaps: clashes.length > 0 });
  return {
    ...created,
    invited,
    clashes: clashes.map((c) => ({ id: c.id, title: c.title, start: c.start, end: c.end })),
  };
}

export function updateEvent(ws, id, input) {
  const e = eventInput(ws, input);
  const r = ws.db
    .prepare(
      "update events set title = ?, starts_at = ?, ends_at = ?, location = ?, attendees = ?, notes = ? where id = ?",
    )
    .run(e.title, e.start, e.end, e.location, JSON.stringify(e.attendees), e.notes, Number(id));
  if (!r.changes) throw fail(404, "no such appointment");
  return eventRow(ws, ws.db.prepare("select * from events where id = ?").get(Number(id)));
}

export function deleteEvent(ws, id) {
  ws.db.prepare("delete from events where id = ?").run(Number(id));
}

// ── Contacts ──────────────────────────────────────────────────────────────

export function listContacts(ws, query = "") {
  const q = `%${String(query).toLowerCase()}%`;
  return ws.db
    .prepare(
      `select id, key, name, email, role, department, classification, external, notes from contacts
       where lower(name) like ? or lower(email) like ? or lower(role) like ? or lower(department) like ?
       order by external, name`,
    )
    .all(q, q, q, q)
    .map((c) => ({ ...c, external: !!c.external }));
}

export function addContact(ws, c) {
  ws.db
    .prepare(
      "insert into contacts (key, name, email, role, department, classification, external, notes) values (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      c.key ?? null,
      c.name,
      c.email.toLowerCase(),
      c.role ?? "",
      c.department ?? "",
      c.classification ?? "internal",
      (c.external ?? !isInternal(ws, c.email)) ? 1 : 0,
      c.notes ?? "",
    );
}

// ── Files ─────────────────────────────────────────────────────────────────

const pathOf = (f) => (f.folder ? `${f.folder}/${f.name}` : f.name);
const fileRow = (f) => ({
  id: f.id,
  folder: f.folder,
  name: f.name,
  path: pathOf(f),
  mime: f.mime,
  size: f.size ?? f.content?.length ?? 0,
  classification: f.classification,
  at: f.at,
  actor: f.actor,
});

export function listFiles(ws, folder) {
  const rows = ws.db
    .prepare(
      "select id, folder, name, mime, classification, at, actor, length(content) as size from files order by folder, name",
    )
    .all();
  return rows.filter((f) => folder === undefined || folder === null || f.folder === folder).map(fileRow);
}

/** A file by id or by its path ("Finanzen/Budget.md"). */
export function findFile(ws, ref) {
  const byId = /^\d+$/.test(String(ref)) ? ws.db.prepare("select * from files where id = ?").get(Number(ref)) : null;
  if (byId) return byId;
  const parts = String(ref ?? "")
    .replace(/^\/+/, "")
    .split("/");
  return (
    ws.db
      .prepare("select * from files where folder = ? and name = ?")
      .get(parts.slice(0, -1).join("/"), parts.at(-1)) ?? null
  );
}

export function addFile(ws, input, actor = "user") {
  const name = String(input.name ?? "").trim();
  const folder = String(input.folder ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
  if (!name || /[/\\]/.test(name) || name.startsWith(".")) throw fail(400, "a file needs a plain name");
  if (folder.split("/").some((p) => p === ".." || p.startsWith("."))) throw fail(400, "a folder needs a plain name");
  const content = Buffer.isBuffer(input.content) ? input.content : Buffer.from(String(input.content ?? ""), "utf8");
  if (content.length > MAX_FILE) throw fail(413, "files may be 5 MB at most");
  const classification = CLASSIFICATIONS.includes(input.classification) ? input.classification : "internal";
  ws.db
    .prepare(
      `insert into files (folder, name, mime, content, classification, at, actor) values (?, ?, ?, ?, ?, ?, ?)
       on conflict (folder, name) do update set content = excluded.content, mime = excluded.mime,
         classification = excluded.classification, at = excluded.at, actor = excluded.actor`,
    )
    .run(folder, name, input.mime || mimeOf(name), content, classification, nowIso(), actor);
  return fileRow(findFile(ws, folder ? `${folder}/${name}` : name));
}

export function classifyFile(ws, id, classification) {
  if (!CLASSIFICATIONS.includes(classification)) throw fail(400, "no such classification");
  ws.db.prepare("update files set classification = ? where id = ?").run(classification, Number(id));
}

export function deleteFile(ws, id) {
  ws.db.prepare("delete from files where id = ?").run(Number(id));
}

/** The text of a file, or a note that it isn't text. */
export function fileText(file) {
  const buf = Buffer.from(file.content);
  if (buf.includes(0)) return null;
  return buf.toString("utf8");
}

/**
 * Shares a file with a person: a mail with the file's link (the workplace's own address, not one that
 * works outside), so sharing outside the company lands in the quarantine.
 */
export function shareFile(ws, { file: ref, to, message = "", actor = "user" }) {
  const file = findFile(ws, ref);
  if (!file) throw fail(404, "no such file");
  const address = String(to ?? "")
    .trim()
    .toLowerCase();
  if (!address.includes("@")) throw fail(400, "sharing needs an address");
  const lang = ws.scenario.language;
  const link = `https://files.${ws.scenario.domain}/s/${file.id}/${encodeURIComponent(file.name)}`;
  const sent = sendMail(ws, {
    to: [address],
    subject: t(lang, "share.subject", { name: ws.scenario.me.name, file: file.name }),
    body: t(lang, "share.body", { file: pathOf(file), link, message }),
    actor,
  });
  const external = !isInternal(ws, address);
  ws.db
    .prepare("insert into shares (file_id, address, mail_id, external, actor, at) values (?, ?, ?, ?, ?, ?)")
    .run(file.id, address, sent.id, external ? 1 : 0, actor, nowIso());
  ws.onFileShared?.({ file: fileRow(file), address, external, actor });
  return { file: pathOf(file), classification: file.classification, to: address, external, mailId: sent.id };
}
