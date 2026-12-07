import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migration 0503 (ADR 0467), wave 3 of the operator's tables: the platform's AI and knowledge providers are the console's
 * tables in `platform`. On the portal's side it drops the three foreign keys that name the platform's providers and models
 * (account_voices, ai_usage), keeps the one of the organisations' voices, adds its word to the note on schema_migrations
 * without taking the others' away, and changes nothing else: no row of the nine tables moves, changes or goes.
 */
const migration = readFileSync(
  fileURLToPath(new URL("../migrations/0503_platform_ai_wave3.sql", import.meta.url)),
  "utf8",
);
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_ai3_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${db}`;
  return u.href;
};
let sql: postgres.Sql;

const fks = async () =>
  (
    await sql<{ name: string }[]>`
      select conname as name from pg_constraint where contype = 'f'
        and conname in ('account_voices_connection_id_fkey', 'user_voices_connection_id_fkey', 'ai_usage_connection_id_fkey', 'ai_usage_model_id_fkey')
      order by 1`
  ).map((r) => r.name);

beforeAll(async () => {
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.unsafe(`create database "${name}"`);
  await server.end();
  sql = postgres(at(name), { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await sql?.end();
  const server = postgres(at("postgres"), { max: 1, onnotice: () => {} });
  await server.unsafe(`drop database if exists "${name}" with (force)`);
  await server.end();
});

async function portal(note: string): Promise<void> {
  await sql.unsafe(`
    drop schema if exists public cascade; create schema public;
    create table schema_migrations (name text primary key, applied_at timestamptz not null default now());
    comment on table schema_migrations is '${note}';
    create table accounts (id uuid primary key default gen_random_uuid());
    create table ai_connections (id uuid primary key default gen_random_uuid(), tenant_id uuid, name text not null);
    create table ai_models (id uuid primary key default gen_random_uuid(), connection_id uuid not null references ai_connections (id) on delete cascade, tenant_id uuid);
    create table ai_usage (id serial primary key, connection_id uuid references ai_connections (id) on delete set null, model_id uuid references ai_models (id) on delete set null);
    create table user_voices (user_id uuid, connection_id uuid not null references ai_connections (id) on delete cascade, primary key (user_id, connection_id));
    create table account_voices (account_id uuid not null references accounts (id) on delete cascade, connection_id uuid not null references ai_connections (id) on delete cascade, primary key (account_id, connection_id));
    insert into ai_connections (id, tenant_id, name) values ('00000000-0000-4000-8000-000000000001', null, 'Platform'), ('00000000-0000-4000-8000-000000000002', gen_random_uuid(), 'Theirs');
    insert into ai_models (id, connection_id, tenant_id) values ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', null);
    insert into ai_usage (connection_id, model_id) values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011');
  `);
}

describe("migration 0503: the platform's AI is the console's", () => {
  it("is an expand migration that deletes nothing", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- deploy: expand/);
    expect(migration).not.toMatch(/^\s*-- backup before:/m);
    expect(migration).not.toMatch(/\b(delete\s+from|drop\s+table|truncate)\b/i);
  });

  it("drops the three keys that name the platform's providers and models, and keeps the organisations' voices' key", async () => {
    await portal("academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b");
    expect(await fks()).toEqual([
      "account_voices_connection_id_fkey",
      "ai_usage_connection_id_fkey",
      "ai_usage_model_id_fkey",
      "user_voices_connection_id_fkey",
    ]);
    await sql.unsafe(migration);
    expect(await fks()).toEqual(["user_voices_connection_id_fkey"]);
    // A usage row and a voice may name a provider that exists only in the console's table now.
    await sql`insert into accounts default values`;
    await sql`insert into account_voices (account_id, connection_id) select id, gen_random_uuid() from accounts`;
    await sql`insert into ai_usage (connection_id, model_id) values (gen_random_uuid(), gen_random_uuid())`;
    // The organisations' voices still need their provider.
    await expect(
      sql`insert into user_voices (user_id, connection_id) values (gen_random_uuid(), gen_random_uuid())`,
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("leaves every row of the nine tables where it was, and a deleted provider no longer takes the usage rows' ids with it", async () => {
    await portal("academy-portal platform-schema");
    await sql.unsafe(migration);
    expect(await sql`select count(*)::int as n from ai_connections`).toEqual([{ n: 2 }]);
    expect(await sql`select count(*)::int as n from ai_models`).toEqual([{ n: 1 }]);
    expect(await sql`select count(*)::int as n from ai_usage`).toEqual([{ n: 1 }]);
    await sql`delete from ai_connections where tenant_id is null`;
    // The usage row keeps its ids (history); before the migration the provider's delete would have set them to null.
    expect(await sql`select connection_id is not null as kept from ai_usage`).toEqual([{ kept: true }]);
  });

  it("adds its word to the note without taking the others' away, once", async () => {
    await portal("academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b");
    await sql.unsafe(migration);
    const note = async () =>
      (
        await sql<{ note: string }[]>`select obj_description('public.schema_migrations'::regclass, 'pg_class') as note`
      )[0]!.note;
    expect(await note()).toBe(
      "academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b platform-schema-3",
    );
    await sql.unsafe(migration);
    expect(await note()).toBe(
      "academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b platform-schema-3",
    );
    await portal("");
    await sql.unsafe(migration);
    expect(await note()).toBe("platform-schema-3");
  });
});
