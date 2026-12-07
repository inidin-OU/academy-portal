import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The contract steps of the operator move (ADR 0465): migration 0500 drops four dead tables (and stops where
 * anything still depends on one), migration 0501 takes the rights of the retired role academy_monitor away and
 * drops it where it owns nothing. Each on a database of its own, with rows.
 */
const read = (f: string) => readFileSync(fileURLToPath(new URL(`../migrations/${f}`, import.meta.url)), "utf8");
const dead = read("0500_dead_tables_dropped.sql");
const monitor = read("0501_academy_monitor_revoked.sql");
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_w19_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${db}`;
  return u.href;
};
let sql: postgres.Sql;
const notices: string[] = [];
const DEAD = ["server_samples", "server_history", "host_probe_pins", "course_lesson_ratings"];

const exists = async (t: string) =>
  (await sql<{ n: number }[]>`select (to_regclass(${`public.${t}`}) is not null)::int as n`)[0]!.n === 1;

beforeAll(async () => {
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.unsafe(`create database "${name}"`);
  await server.end();
  sql = postgres(at(name), { max: 1, onnotice: (n) => notices.push(n.message ?? "") });
});
afterAll(async () => {
  await sql?.end();
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.unsafe(`drop role if exists academy_monitor`);
  await server.end();
});

async function withDeadTables(): Promise<void> {
  await sql.unsafe(`
    drop schema if exists public cascade; create schema public;
    create table server_samples (id serial primary key, sampled_at timestamptz default now());
    create table server_history (id serial primary key, sampled_at timestamptz default now());
    create table host_probe_pins (host text primary key, fingerprint text);
    create table learning_objects (id uuid primary key default gen_random_uuid());
    create table course_lesson_ratings (id uuid primary key default gen_random_uuid(), learning_object_id uuid references learning_objects (id));
    create table customers (id serial primary key, note text);
    insert into server_samples select g from generate_series(1, 3) g;
    insert into server_history select g from generate_series(1, 5) g;
    insert into host_probe_pins values ('h', 'fp');
    insert into customers (note) select 'c' || g from generate_series(1, 7) g;
  `);
}

describe("migration 0500: the dead tables", () => {
  it("is a contract migration that names the tables to back up", () => {
    expect(dead.split("\n")[0]).toMatch(/^-- deploy: contract/);
    expect(dead).toMatch(/^-- backup before: server_samples server_history host_probe_pins course_lesson_ratings$/m);
  });

  it("drops the four, counts their rows before, and touches nothing else", async () => {
    await withDeadTables();
    notices.length = 0;
    await sql.unsafe(dead);
    for (const t of DEAD) expect(await exists(t), t).toBe(false);
    expect(notices.join("\n")).toContain('"server_history": 5');
    expect(notices.join("\n")).toContain('"server_samples": 3');
    const [c] = await sql<{ n: number }[]>`select count(*)::int as n from customers`;
    expect(c!.n).toBe(7);
    expect(await exists("learning_objects")).toBe(true);
    // Run again where they are gone: nothing to do.
    await sql.unsafe(dead);
  });

  it("stops, dropping nothing, where a view still depends on one", async () => {
    await withDeadTables();
    await sql.unsafe(`create view history_view as select * from server_history`);
    await expect(sql.unsafe(dead)).rejects.toMatchObject({ code: "2BP01" });
    // (The migration runs in one transaction: nothing of it stays.)
    for (const t of DEAD) expect(await exists(t), t).toBe(true);
    const [rows] = await sql<{ n: number }[]>`select count(*)::int as n from server_history`;
    expect(rows!.n).toBe(5);
  });
});

describe("migration 0501: academy_monitor", () => {
  it("is a contract migration", () => {
    expect(monitor.split("\n")[0]).toMatch(/^-- deploy: contract/);
  });

  it("does nothing where the role isn't there", async () => {
    await sql.unsafe(`drop role if exists academy_monitor`);
    await sql.unsafe(monitor);
    expect(await sql`select 1 from pg_roles where rolname = 'academy_monitor'`).toHaveLength(0);
  });

  it("takes its rights and drops it where it owns nothing, leaving the data", async () => {
    await withDeadTables();
    await sql.unsafe(`
      create role academy_monitor nologin;
      grant select on customers, server_samples to academy_monitor;
      grant usage on schema public to academy_monitor;
      grant usage, select on sequence customers_id_seq to academy_monitor;
      create function figure() returns int language sql as 'select 1';
      grant execute on function figure() to academy_monitor;`);
    notices.length = 0;
    await sql.unsafe(monitor);
    expect(await sql`select 1 from pg_roles where rolname = 'academy_monitor'`).toHaveLength(0);
    expect(notices.join("\n")).toContain("the role academy_monitor is dropped");
    const [c] = await sql<{ n: number }[]>`select count(*)::int as n from customers`;
    expect(c!.n).toBe(7);
  });

  it("revokes but keeps the role where it owns an object, and says so", async () => {
    await withDeadTables();
    await sql.unsafe(`
      create role academy_monitor nologin;
      grant select on customers to academy_monitor;
      grant create on schema public to academy_monitor;
      create table by_monitor (id int);
      alter table by_monitor owner to academy_monitor;`);
    notices.length = 0;
    await sql.unsafe(monitor);
    expect(await sql`select 1 from pg_roles where rolname = 'academy_monitor'`).toHaveLength(1);
    expect(notices.join("\n")).toMatch(/academy_monitor owns 1 objects: the role stays/);
    const [r] = await sql<
      { can: boolean }[]
    >`select has_table_privilege('academy_monitor', 'customers', 'select') as can`;
    expect(r!.can).toBe(false);
    await sql.unsafe(`drop owned by academy_monitor; drop role academy_monitor`);
  });
});
