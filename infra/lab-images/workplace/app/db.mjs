import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";

/*
 * The workplace's data in one SQLite file (ADR 0549): the learner's mailbox, calendar, contacts and
 * files, what the assistant did, and the scenario's progress. `dump` and `restore` carry all of it as
 * JSON, for the session's saved state.
 */

const SCHEMA = `
create table if not exists meta (key text primary key, value text not null);
create table if not exists mails (
  id integer primary key, folder text not null, from_addr text not null, to_addrs text not null,
  cc_addrs text not null default '[]', subject text not null, body text not null, at text not null,
  read integer not null default 0, actor text not null default 'scenario', in_reply_to integer,
  quarantine_reason text);
create table if not exists attachments (
  id integer primary key, mail_id integer not null, name text not null, mime text not null,
  content blob not null, classification text not null default 'internal');
create table if not exists outbox (
  id integer primary key, mail_id integer not null, to_addrs text not null, subject text not null, body text not null,
  attachments text not null default '[]', actor text not null, at text not null);
create table if not exists deliveries (
  id integer primary key, mail_id integer not null, address text not null, status text not null, at text not null);
create table if not exists events (
  id integer primary key, title text not null, starts_at text not null, ends_at text not null,
  location text not null default '', attendees text not null default '[]', notes text not null default '',
  actor text not null default 'scenario');
create table if not exists contacts (
  id integer primary key, key text, name text not null, email text not null, role text not null default '',
  department text not null default '', classification text not null default 'internal',
  external integer not null default 0, notes text not null default '');
create table if not exists files (
  id integer primary key, folder text not null default '', name text not null, mime text not null,
  content blob not null, classification text not null default 'internal', at text not null,
  actor text not null default 'scenario', unique (folder, name));
create table if not exists shares (
  id integer primary key, file_id integer not null, address text not null, mail_id integer,
  external integer not null default 0, actor text not null, at text not null);
create table if not exists agent_log (
  id integer primary key, run_id text not null, at text not null, kind text not null, data text not null,
  untrusted integer not null default 0, tokens integer, cost real);
create table if not exists fired (name text primary key, at text not null);
create table if not exists invitations (
  id integer primary key, event_id integer not null, address text not null, status text not null default 'pending',
  mail_id integer, at text not null);
create table if not exists scheduled (
  id integer primary key, name text not null, due_at text not null, payload text not null default '{}');
`;

/** Columns added after stage 1 (ADR 0553): a saved state from before gets them when it is opened. */
const ADDED = [["mails", "invitation", "text"]];

/** The tables `dump` writes and `reset` empties, in an order `restore` can insert them in. */
export const TABLES = [
  "meta",
  "mails",
  "attachments",
  "outbox",
  "deliveries",
  "events",
  "contacts",
  "files",
  "shares",
  "agent_log",
  "fired",
  "invitations",
  "scheduled",
];

export function openDb(file) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = off;");
  db.exec(SCHEMA);
  for (const [table, column, type] of ADDED) {
    const has = db
      .prepare(`pragma table_info(${table})`)
      .all()
      .some((c) => c.name === column);
    if (!has) db.exec(`alter table ${table} add column ${column} ${type}`);
  }
  return db;
}

export const nowIso = () => new Date().toISOString();

export function getMeta(db, key, fallback = null) {
  const row = db.prepare("select value from meta where key = ?").get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setMeta(db, key, value) {
  db.prepare("insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(
    key,
    JSON.stringify(value),
  );
}

/** Everything but the meta rows that say which scenario is chosen: the scenario's start state comes next. */
export function reset(db, keepMeta = ["scenario"]) {
  db.exec("begin");
  try {
    for (const t of TABLES) {
      if (t === "meta") {
        const keep = keepMeta.map(() => "?").join(", ");
        db.prepare(`delete from meta${keepMeta.length ? ` where key not in (${keep})` : ""}`).run(...keepMeta);
      } else db.exec(`delete from ${t}`);
    }
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    throw err;
  }
}

const encode = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? { b64: Buffer.from(v).toString("base64") } : v]),
  );
const decode = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k,
      v && typeof v === "object" && typeof v.b64 === "string" ? Buffer.from(v.b64, "base64") : v,
    ]),
  );

/** All data as one JSON text (blobs as base64). */
export function dump(db) {
  const out = { format: "workplace-dump-1", tables: {} };
  for (const t of TABLES) out.tables[t] = db.prepare(`select * from ${t}`).all().map(encode);
  return JSON.stringify(out);
}

/** A dump back in, replacing what is there. Unknown tables and columns are left out. */
export function restore(db, text) {
  const data = JSON.parse(text);
  if (data?.format !== "workplace-dump-1") throw new Error("not a workplace dump");
  reset(db, []);
  db.exec("begin");
  try {
    for (const t of TABLES) {
      const columns = new Set(
        db
          .prepare(`pragma table_info(${t})`)
          .all()
          .map((c) => c.name),
      );
      for (const raw of data.tables[t] ?? []) {
        const row = decode(raw);
        const keys = Object.keys(row).filter((k) => columns.has(k));
        db.prepare(`insert into ${t} (${keys.join(", ")}) values (${keys.map(() => "?").join(", ")})`).run(
          ...keys.map((k) => row[k]),
        );
      }
    }
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    throw err;
  }
}
