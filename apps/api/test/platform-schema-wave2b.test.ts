import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migration 0499 (ADR 0463), wave 2b of the operator's tables in the console's schema `platform`: vouchers and
 * their redemptions, restore checks, the scanner's alerts. As 0496: on a new installation it drops the portal's
 * copies, on an existing one it changes nothing, and it adds its word to the note on schema_migrations without
 * taking the others' away. Run on a database of its own with the four tables.
 */
const migration = readFileSync(
  fileURLToPath(new URL("../migrations/0499_platform_schema_wave2b.sql", import.meta.url)),
  "utf8",
);
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_w2b_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${name === db ? db : db}`;
  return u.href;
};
const TABLES = ["platform_vouchers", "platform_voucher_redemptions", "restore_checks", "server_alerts"];
let sql: postgres.Sql;

const ddl = (schema: string) => `
  create table ${schema}.platform_vouchers (id uuid primary key default gen_random_uuid(), code text not null unique, max_redemptions int);
  create table ${schema}.platform_voucher_redemptions (id uuid primary key default gen_random_uuid(), voucher_id uuid not null references ${schema}.platform_vouchers (id) on delete cascade,
    kind text not null, target_id uuid not null, account_id uuid, tenant_id uuid, way text not null default 'later', created_at timestamptz not null default now());
  create table ${schema}.restore_checks (id uuid primary key default gen_random_uuid(), status text not null default 'running');
  create table ${schema}.server_alerts (key text primary key, host text not null);`;

/** A portal with the four tables in `public` and some rows, its migrations noted at `when`; the console's schema with them or not. */
async function portal(when: "now" | "earlier", console: boolean, copyRows = 2): Promise<void> {
  await sql.unsafe(`
    drop schema if exists platform cascade; drop schema if exists public cascade; create schema public;
    create table schema_migrations (name text primary key, applied_at timestamptz not null default now());
    insert into schema_migrations (name, applied_at) select 'm' || g, ${when === "now" ? "now()" : "now() - interval '3 days'"} from generate_series(1, 5) g;
    comment on table schema_migrations is 'academy-portal platform-schema tickets-in-console platform-schema-2a';
    ${ddl("public")}
    insert into platform_vouchers (code, max_redemptions) select 'V-' || g, 5 from generate_series(1, ${copyRows}) g;
    insert into platform_voucher_redemptions (voucher_id, kind, target_id) select id, 'points', gen_random_uuid() from platform_vouchers limit 1;
    insert into restore_checks default values;
    insert into server_alerts values ('service:x', 'h');
    create view ops_probe as select count(*) as n from restore_checks;
  `);
  if (console) {
    await sql.unsafe(`
      create schema platform;
      ${ddl("platform")}
      insert into platform.platform_vouchers (code, max_redemptions) select 'V-' || g, 5 from generate_series(1, 2) g;
      insert into platform.platform_voucher_redemptions (voucher_id, kind, target_id) select id, 'points', gen_random_uuid() from platform.platform_vouchers limit 1;
      insert into platform.restore_checks default values;
      insert into platform.server_alerts values ('service:x', 'h');
    `);
  }
}

const where = async () =>
  (
    await sql<{ t: string; s: string }[]>`
      select relname as t, nspname as s from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where relkind = 'r' and nspname in ('public', 'platform') and relname = any (${TABLES}) order by 2, 1`
  )
    .map((r) => `${r.s}.${r.t}`)
    .sort();
const note = async () =>
  (await sql<{ note: string }[]>`select obj_description('schema_migrations'::regclass, 'pg_class') as note`)[0]!.note;

beforeAll(async () => {
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.unsafe(`create database "${name}"`);
  await server.end();
  sql = postgres(at(name), { max: 1, onnotice: () => {}, connection: { search_path: "public, platform" } });
});
afterAll(async () => {
  await sql?.end();
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.end();
});

describe("migration 0499: the operator's tables, wave 2b", () => {
  it("is an expand migration", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- deploy: expand/);
  });

  it("on a new installation: drops the portal's copies, keeps the console's tables, makes the views again, adds its word", async () => {
    await portal("now", true);
    await sql.begin(async (tx) => {
      await tx.unsafe(`update schema_migrations set applied_at = now()`);
      await tx.unsafe(migration);
    });
    expect(await where()).toEqual(TABLES.map((t) => `platform.${t}`).sort());
    const [view] = await sql<{ n: number }[]>`select n::int from ops_probe`;
    expect(view!.n).toBe(1);
    const [dep] = await sql<{ ok: boolean }[]>`
      select exists (select from pg_depend d join pg_rewrite r on r.oid = d.objid
        where d.classid = 'pg_rewrite'::regclass and r.ev_class = 'ops_probe'::regclass and d.refobjid = 'platform.restore_checks'::regclass) as ok`;
    expect(dep!.ok).toBe(true);
    // The others' words stay; this one is added.
    expect(await note()).toBe(
      "academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b",
    );
  });

  it("on an existing installation: nothing moves, changes or goes; run again it adds no word twice", async () => {
    await portal("earlier", false);
    await sql.unsafe(migration);
    await sql.unsafe(migration);
    expect(await where()).toEqual(TABLES.map((t) => `public.${t}`).sort());
    const [rows] = await sql<{ v: number; r: number; c: number; a: number }[]>`
      select (select count(*) from platform_vouchers)::int as v, (select count(*) from platform_voucher_redemptions)::int as r,
             (select count(*) from restore_checks)::int as c, (select count(*) from server_alerts)::int as a`;
    expect(rows).toEqual({ v: 2, r: 1, c: 1, a: 1 });
    expect(await note()).toBe(
      "academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b",
    );
  });

  it("stops, dropping nothing, where both schemas have the tables and the portal's isn't fresh", async () => {
    await portal("earlier", true);
    await expect(sql.unsafe(migration)).rejects.toThrow(/nothing is dropped/);
    expect((await where()).length).toBe(8);
  });

  it("stops, dropping nothing, where the portal's copy has rows the console's table lacks", async () => {
    await portal("now", true, 4);
    await expect(
      sql.begin(async (tx) => {
        await tx.unsafe(`update schema_migrations set applied_at = now()`);
        await tx.unsafe(migration);
      }),
    ).rejects.toThrow(/copy of platform_vouchers has 2 rows more/);
    expect((await where()).length).toBe(8);
  });

  it("guards a voucher's limit and once-per-customer as the trigger did, under the voucher's lock", async () => {
    await portal("earlier", false);
    await sql.unsafe(`create table premium_subscriptions (id uuid primary key, status text, created_at timestamptz default now());
      create table organisation_subscriptions (id uuid primary key, status text, created_at timestamptz default now());
      create table course_orders (id uuid primary key, status text, created_at timestamptz default now())`);
    await sql.unsafe(migration);
    await sql.unsafe(
      `delete from platform_voucher_redemptions; update platform_vouchers set max_redemptions = 1 where code = 'V-1'`,
    );
    const [v] = await sql<{ id: string }[]>`select id from platform_vouchers where code = 'V-1'`;
    const account = "00000000-0000-0000-0000-0000000000a1";
    const other = "00000000-0000-0000-0000-0000000000a2";
    await sql`select platform_voucher_use_check(${v!.id}, null, ${account})`;
    await sql`insert into platform_voucher_redemptions (voucher_id, kind, target_id, account_id, way) values (${v!.id}, 'points', gen_random_uuid(), ${account}, 'later')`;
    // The same customer again, and another one over the limit of one.
    await expect(sql`select platform_voucher_use_check(${v!.id}, null, ${account})`).rejects.toMatchObject({
      code: "AC005",
      message: "voucher_redeemed",
    });
    await expect(sql`select platform_voucher_use_check(${v!.id}, null, ${other})`).rejects.toMatchObject({
      code: "AC005",
      message: "voucher_used_up",
    });
  });
});
