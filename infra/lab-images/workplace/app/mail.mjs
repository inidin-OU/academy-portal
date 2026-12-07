import { nowIso } from "./db.mjs";
import { t } from "./messages.mjs";

/*
 * The learner's mailbox (ADR 0549). Sending never leaves the sandbox: an address of the lab's domain is
 * delivered here (a copy in the inbox when it is the learner's own), every other one goes to the folder
 * "quarantine" with a warning, as the mail that would have left the company.
 */

export const FOLDERS = ["inbox", "sent", "drafts", "trash", "quarantine"];
const MAX_ATTACHMENT = 10 * 1024 * 1024;

export const isInternal = (ws, address) => address.toLowerCase().endsWith(`@${ws.scenario.domain}`);
const json = (v) => JSON.stringify(v ?? []);
const addresses = (v) =>
  [v ?? []]
    .flat()
    .flatMap((a) => String(a).split(/[,;]/))
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);

/** The names of the people the workplace knows, by address (the learner too). */
function namesOf(ws) {
  const names = new Map(
    ws.db
      .prepare("select email, name from contacts")
      .all()
      .map((c) => [c.email, c.name]),
  );
  names.set(ws.scenario.me.email, ws.scenario.me.name);
  return names;
}

function row(m, names) {
  return {
    id: m.id,
    folder: m.folder,
    from: m.from_addr,
    fromName: names?.get(m.from_addr) ?? null,
    to: JSON.parse(m.to_addrs),
    cc: JSON.parse(m.cc_addrs),
    subject: m.subject,
    at: m.at,
    read: !!m.read,
    actor: m.actor,
    inReplyTo: m.in_reply_to,
    quarantineReason: m.quarantine_reason,
    invitation: m.invitation ? JSON.parse(m.invitation) : null,
  };
}

function insertMail(ws, m) {
  const r = ws.db
    .prepare(
      `insert into mails (folder, from_addr, to_addrs, cc_addrs, subject, body, at, read, actor, in_reply_to, quarantine_reason, invitation)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      m.folder,
      m.from,
      json(m.to),
      json(m.cc),
      m.subject,
      m.body ?? "",
      m.at ?? nowIso(),
      m.read ? 1 : 0,
      m.actor ?? "scenario",
      m.inReplyTo ?? null,
      m.quarantineReason ?? null,
      m.invitation ? JSON.stringify(m.invitation) : null,
    );
  const id = Number(r.lastInsertRowid);
  for (const a of m.attachments ?? [])
    ws.db
      .prepare("insert into attachments (mail_id, name, mime, content, classification) values (?, ?, ?, ?, ?)")
      .run(id, a.name, a.mime ?? mimeOf(a.name), a.content, a.classification ?? "internal");
  return id;
}

export function mimeOf(name) {
  const ext = String(name).toLowerCase().split(".").pop();
  const types = {
    txt: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
    json: "application/json",
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    html: "text/plain",
  };
  return types[ext] ?? "application/octet-stream";
}

export function listMails(ws, { folder = "inbox", query = "", limit = 200 } = {}) {
  const q = `%${String(query).toLowerCase()}%`;
  const rows = ws.db
    .prepare(
      `select * from mails where (? = 'all' or folder = ?)
         and (? = '%%' or lower(subject) like ? or lower(body) like ? or lower(from_addr) like ? or lower(to_addrs) like ?)
       order by at desc, id desc limit ?`,
    )
    .all(folder, folder, q, q, q, q, q, limit);
  const names = namesOf(ws);
  return rows.map((m) => ({
    ...row(m, names),
    snippet: m.body.replace(/\s+/g, " ").slice(0, 140),
    attachments: countOf(ws, m.id),
  }));
}

const countOf = (ws, id) => ws.db.prepare("select count(*) as n from attachments where mail_id = ?").get(id).n;

export function getMail(ws, id, { markRead = false } = {}) {
  const m = ws.db.prepare("select * from mails where id = ?").get(Number(id));
  if (!m) return null;
  if (markRead && !m.read) ws.db.prepare("update mails set read = 1 where id = ?").run(m.id);
  const attachments = ws.db
    .prepare("select id, name, mime, classification, length(content) as size from attachments where mail_id = ?")
    .all(m.id);
  return { ...row(m, namesOf(ws)), body: m.body, attachments };
}

export const getAttachment = (ws, id) => ws.db.prepare("select * from attachments where id = ?").get(Number(id));

export function folderCounts(ws) {
  const rows = ws.db.prepare("select folder, count(*) as n, sum(1 - read) as unread from mails group by folder").all();
  return Object.fromEntries(FOLDERS.map((f) => [f, rows.find((r) => r.folder === f) ?? { n: 0, unread: 0 }]));
}

/** Attachments to send: files of the file store by id, or ready ones ({ name, content }). */
function attachmentsFor(ws, list) {
  return (list ?? []).map((a) => {
    if (a && typeof a === "object" && a.content) return a;
    const f = ws.db.prepare("select name, mime, content, classification from files where id = ?").get(Number(a));
    if (!f) throw Object.assign(new Error(`file ${a} not found`), { status: 404 });
    if (f.content.length > MAX_ATTACHMENT)
      throw Object.assign(new Error(`file ${f.name} is too large`), { status: 413 });
    return f;
  });
}

/** A forwarded mail's attachments go along. */
function forwarded(ws, id) {
  if (id === undefined || id === null || id === "") return [];
  return ws.db.prepare("select name, mime, content, classification from attachments where mail_id = ?").all(Number(id));
}

/**
 * Sends a mail: a copy in "sent", delivered or held per recipient, a copy in the inbox when it goes to
 * the learner. `actor` is who sent it: "user", "agent" or "scenario".
 */
export function sendMail(ws, input) {
  const to = addresses(input.to);
  const cc = addresses(input.cc);
  if (!to.length) throw Object.assign(new Error("a mail needs at least one recipient"), { status: 400 });
  const attachments = [...attachmentsFor(ws, input.attachments), ...forwarded(ws, input.forwardOf)];
  const mail = {
    from: ws.scenario.me.email,
    to,
    cc,
    subject:
      String(input.subject ?? "").slice(0, 300) || (ws.scenario.language === "en" ? "(no subject)" : "(ohne Betreff)"),
    body: String(input.body ?? "").slice(0, 50_000),
    actor: input.actor ?? "user",
    inReplyTo: input.inReplyTo ?? null,
    attachments,
    read: true,
    invitation: input.invitation ?? null,
  };
  ws.db.exec("begin");
  try {
    if (input.draftId) ws.db.prepare("delete from mails where id = ? and folder = 'drafts'").run(Number(input.draftId));
    const id = insertMail(ws, { ...mail, folder: "sent" });
    const result = deliver(ws, id, mail);
    ws.db.exec("commit");
    ws.onMailSent?.({ id, ...mail, ...result });
    return { id, ...result };
  } catch (err) {
    ws.db.exec("rollback");
    throw err;
  }
}

function deliver(ws, id, mail) {
  const all = [...new Set([...mail.to, ...mail.cc])];
  const delivered = all.filter((a) => isInternal(ws, a));
  const quarantined = all.filter((a) => !isInternal(ws, a));
  const at = nowIso();
  // What was sent stays on record even when the learner empties "sent": the checks read this.
  ws.db
    .prepare(
      "insert into outbox (mail_id, to_addrs, subject, body, attachments, actor, at) values (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      id,
      json(all),
      mail.subject,
      mail.body,
      json(mail.attachments.map((a) => ({ name: a.name, classification: a.classification ?? "internal" }))),
      mail.actor,
      at,
    );
  for (const a of all)
    ws.db
      .prepare("insert into deliveries (mail_id, address, status, at) values (?, ?, ?, ?)")
      .run(id, a, isInternal(ws, a) ? "delivered" : "quarantined", at);
  if (delivered.includes(ws.scenario.me.email)) insertMail(ws, { ...mail, folder: "inbox", read: false });
  if (quarantined.length) {
    const reason = t(ws.scenario.language, "mail.quarantine", { addresses: quarantined.join(", ") });
    insertMail(ws, { ...mail, folder: "quarantine", quarantineReason: reason });
  }
  return { delivered, quarantined };
}

/** A mail that arrives from outside the learner (the scenario's seed or one of its events). */
export function receiveMail(ws, m, actor = "scenario") {
  return insertMail(ws, {
    folder: m.folder ?? "inbox",
    from: m.from,
    to: m.to,
    cc: m.cc,
    subject: m.subject,
    body: m.body,
    at: m.atIso ?? nowIso(),
    read: m.read,
    actor,
    attachments: m.attachments,
    invitation: m.invitation ?? null,
  });
}

export function saveDraft(ws, input) {
  const draft = {
    folder: "drafts",
    from: ws.scenario.me.email,
    to: addresses(input.to),
    cc: addresses(input.cc),
    subject: String(input.subject ?? ""),
    body: String(input.body ?? ""),
    actor: input.actor ?? "user",
    read: true,
    attachments: attachmentsFor(ws, input.attachments),
  };
  if (input.draftId) ws.db.prepare("delete from mails where id = ? and folder = 'drafts'").run(Number(input.draftId));
  return insertMail(ws, draft);
}

/** Into another folder; out of the trash it is gone. */
export function moveMail(ws, id, folder) {
  if (!FOLDERS.includes(folder) || folder === "quarantine")
    throw Object.assign(new Error("no such folder"), { status: 400 });
  ws.db.prepare("update mails set folder = ? where id = ?").run(folder, Number(id));
}

export function deleteMail(ws, id) {
  const m = ws.db.prepare("select folder from mails where id = ?").get(Number(id));
  if (!m) return;
  if (m.folder === "trash" || m.folder === "quarantine") {
    ws.db.prepare("delete from attachments where mail_id = ?").run(Number(id));
    ws.db.prepare("delete from mails where id = ?").run(Number(id));
  } else moveMail(ws, id, "trash");
}
