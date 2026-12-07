import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migration 0496 (ADR 0459), wave 2a of the operator's tables in the console's schema `platform`: on a
 * new installation it drops the portal's own copies (after the console's tables, which it checks, have
 * the same start values); on an existing one it changes NOTHING, whatever the data; and it stops, with
 * both left, where it can't be sure. Run on a database of its own with a few of the tables.
 */
const migration = readFileSync(
  fileURLToPath(new URL("../migrations/0496_platform_schema_wave2a.sql", import.meta.url)),
  "utf8",
);
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_w2a_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${db}`;
  return u.href;
};
let sql: postgres.Sql;

/** A portal with a few of the 28 tables in `public`, some rows, a view on one, and its migrations noted at `when`. */
async function portal(when: "now" | "earlier", console: boolean, copyRows: number = 3): Promise<void> {
  await sql.unsafe(`
    drop schema if exists platform cascade; drop schema if exists public cascade; create schema public;
    create table schema_migrations (name text primary key, applied_at timestamptz not null default now());
    insert into schema_migrations (name, applied_at) select 'm' || g, ${when === "now" ? "now()" : "now() - interval '3 days'"} from generate_series(1, 5) g;
    create table course_features (key text primary key, prices jsonb not null);
    create table platform_proxies (id uuid primary key default gen_random_uuid(), name text not null);
    create table platform_proxy_uses (id bigserial primary key, proxy_id uuid references platform_proxies (id), host text not null);
    create table platform_stripe (id boolean primary key default true, secret_key bytea not null);
    create table course_feature_grants (id serial primary key, feature text not null references course_features (key));
    insert into course_features select 'f' || g, '{}' from generate_series(1, ${copyRows}) g;
    insert into platform_proxies (name) values ('P1');
    insert into platform_proxy_uses (proxy_id, host) select id, 'h' from platform_proxies;
    insert into platform_stripe (secret_key) values ('\\x01');
    insert into course_feature_grants (feature) values ('f1');
    create view ops_probe as select count(*) as n from course_features;
  `);
  if (console) {
    await sql.unsafe(`
      create schema platform;
      create table platform.course_features (key text primary key, prices jsonb not null);
      create table platform.platform_proxies (id uuid primary key default gen_random_uuid(), name text not null);
      create table platform.platform_proxy_uses (id bigserial primary key, proxy_id uuid, host text not null);
      create table platform.platform_stripe (id boolean primary key default true, secret_key bytea not null);
      insert into platform.course_features select 'f' || g, '{}' from generate_series(1, 3) g;
      insert into platform.platform_proxies (name) values ('P1');
      insert into platform.platform_proxy_uses (proxy_id, host) select id, 'h' from platform.platform_proxies;
      insert into platform.platform_stripe (secret_key) values ('\\x01');
    `);
  }
}

const where = async () =>
  (
    await sql<{ t: string; s: string }[]>`
      select relname as t, nspname as s from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where relkind = 'r' and nspname in ('public', 'platform') and relname = any (${["course_features", "platform_proxies", "platform_proxy_uses", "platform_stripe"]})
      order by 2, 1`
  ).map((r) => `${r.s}.${r.t}`);

beforeAll(async () => {
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.unsafe(`create database "${name}"`);
  await server.end();
  // As the portal's role finds its tables (ADR 0449): its own schema first, the console's after.
  sql = postgres(at(name), { max: 1, onnotice: () => {}, connection: { search_path: "public, platform" } });
});
afterAll(async () => {
  await sql?.end();
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.end();
});

describe("migration 0496: the operator's tables, wave 2a", () => {
  it("is an expand migration", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- deploy: expand/);
  });

  it("on a new installation: drops the portal's copies, leaves the console's tables and rows, makes the views again", async () => {
    await portal("now", true);
    await sql.begin(async (tx) => {
      await tx.unsafe(`update schema_migrations set applied_at = now()`);
      await tx.unsafe(migration);
    });
    expect(await where()).toEqual([
      "platform.course_features",
      "platform.platform_proxies",
      "platform.platform_proxy_uses",
      "platform.platform_stripe",
    ]);
    const [rows] = await sql<{ n: number }[]>`select count(*)::int as n from platform.course_features`;
    expect(rows!.n).toBe(3);
    // The portal's view on its own copy is the console's table's now.
    const [view] = await sql<{ n: number }[]>`select n::int from ops_probe`;
    expect(view!.n).toBe(3);
    const [dep] = await sql<{ ok: boolean }[]>`
      select exists (select from pg_depend d join pg_rewrite r on r.oid = d.objid
        where d.classid = 'pg_rewrite'::regclass and r.ev_class = 'ops_probe'::regclass and d.refobjid = 'platform.course_features'::regclass) as ok`;
    expect(dep!.ok).toBe(true);
    const [note] = await sql<
      { note: string }[]
    >`select obj_description('schema_migrations'::regclass, 'pg_class') as note`;
    expect(note!.note).toBe("academy-portal platform-schema platform-schema-2a");
  });

  it("on an existing installation: nothing moves, changes or goes, and the note is made", async () => {
    await portal("earlier", false);
    await sql.unsafe(migration);
    expect(await where()).toEqual([
      "public.course_features",
      "public.platform_proxies",
      "public.platform_proxy_uses",
      "public.platform_stripe",
    ]);
    const [rows] = await sql<{ f: number; p: number; u: number; s: number; g: number }[]>`
      select (select count(*) from course_features)::int as f, (select count(*) from platform_proxies)::int as p,
             (select count(*) from platform_proxy_uses)::int as u, (select count(*) from platform_stripe)::int as s,
             (select count(*) from course_feature_grants)::int as g`;
    expect(rows).toEqual({ f: 3, p: 1, u: 1, s: 1, g: 1 });
    // Its foreign keys are as they were: the move (the console's, later) drops them, not this.
    const [fk] = await sql<{ n: number }[]>`select count(*)::int as n from pg_constraint where contype = 'f'`;
    expect(fk!.n).toBe(2);
    const [note] = await sql<
      { note: string }[]
    >`select obj_description('schema_migrations'::regclass, 'pg_class') as note`;
    expect(note!.note).toContain("platform-schema-2a");
  });

  it("stops, dropping nothing, where both schemas have a table and the portal's isn't fresh", async () => {
    await portal("earlier", true);
    await expect(sql.unsafe(migration)).rejects.toThrow(/nothing is dropped/);
    expect((await where()).length).toBe(8);
    const [rows] = await sql<{ n: number }[]>`select count(*)::int as n from public.course_features`;
    expect(rows!.n).toBe(3);
  });

  it("stops, dropping nothing, where the portal's copy has rows the console's table lacks", async () => {
    await portal("now", true, 5);
    await expect(
      sql.begin(async (tx) => {
        await tx.unsafe(`update schema_migrations set applied_at = now()`);
        await tx.unsafe(migration);
      }),
    ).rejects.toThrow(/public.*course_features.*2 rows more|copy of course_features has 2 rows more/);
    expect((await where()).length).toBe(8);
  });

  it("does nothing when the console's schema has none of the tables yet (an older console)", async () => {
    await portal("now", false);
    await sql.begin(async (tx) => {
      await tx.unsafe(`update schema_migrations set applied_at = now()`);
      await tx.unsafe(migration);
    });
    expect(await where()).toEqual([
      "public.course_features",
      "public.platform_proxies",
      "public.platform_proxy_uses",
      "public.platform_stripe",
    ]);
  });
});
