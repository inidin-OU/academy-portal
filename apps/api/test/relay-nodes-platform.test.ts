import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migration 0509 (ADR 0477): the live relay's nodes are the console's (platform.relay_nodes). On a new installation it
 * drops the portal's empty copy, with the foreign key from relay_sessions; on an existing one it changes nothing; it
 * adds its word to the note on schema_migrations without taking the others' away. Run on a database of its own.
 */
const migration = readFileSync(
  fileURLToPath(new URL("../migrations/0509_relay_nodes_platform.sql", import.meta.url)),
  "utf8",
);
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_relay_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${db}`;
  return u.href;
};
let sql: postgres.Sql;

const nodes = (schema: string) =>
  `create table ${schema}.relay_nodes (id uuid primary key default gen_random_uuid(), name text not null unique, enabled boolean not null default true);`;

/** A portal with relay_nodes in `public` (and nodes in it), its migrations noted at `when`; the console's table or not. */
async function portal(when: "now" | "earlier", console: boolean, rows = 0): Promise<void> {
  await sql.unsafe(`
    drop schema if exists platform cascade; drop schema if exists public cascade; create schema public;
    create table schema_migrations (name text primary key, applied_at timestamptz not null default now());
    insert into schema_migrations (name, applied_at) select 'm' || g, ${when === "now" ? "now()" : "now() - interval '3 days'"} from generate_series(1, 5) g;
    comment on table schema_migrations is 'academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b';
    ${nodes("public")}
    create table relay_sessions (id uuid primary key, node_id uuid not null references relay_nodes (id) on delete cascade);
    insert into relay_nodes (name) select 'n' || g from generate_series(1, ${rows}) g;
    insert into relay_sessions select gen_random_uuid(), id from relay_nodes;
  `);
  if (console)
    await sql.unsafe(
      `create schema platform; ${nodes("platform")} insert into platform.relay_nodes (name) values ('main');`,
    );
}
const where = async () =>
  (
    await sql<{ s: string }[]>`
      select nspname as s from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where relkind = 'r' and relname = 'relay_nodes' order by 1`
  ).map((r) => r.s);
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

describe("migration 0509: the live relay's nodes in the console's schema", () => {
  it("is an expand migration", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- deploy: expand/);
  });

  it("on a new installation: drops the portal's empty copy and its foreign key, keeps the console's table, adds its word", async () => {
    await portal("now", true);
    await sql.begin(async (tx) => {
      await tx.unsafe(`update schema_migrations set applied_at = now()`);
      await tx.unsafe(migration);
    });
    expect(await where()).toEqual(["platform"]);
    const [fk] = await sql<{ n: number }[]>`
      select count(*)::int as n from pg_constraint where contype = 'f' and conrelid = 'relay_sessions'::regclass`;
    expect(fk!.n).toBe(0);
    // A session names the console's node by its id.
    await sql`insert into relay_sessions select gen_random_uuid(), id from platform.relay_nodes`;
    expect(await note()).toBe(
      "academy-portal platform-schema tickets-in-console platform-schema-2a platform-schema-2b relay-nodes-platform",
    );
  });

  it("on an existing installation: nothing moves, changes or goes; run again it adds no word twice", async () => {
    await portal("earlier", false, 2);
    await sql.unsafe(migration);
    await sql.unsafe(migration);
    expect(await where()).toEqual(["public"]);
    const [rows] = await sql<{ n: number; s: number }[]>`
      select (select count(*) from relay_nodes)::int as n, (select count(*) from relay_sessions)::int as s`;
    expect(rows).toEqual({ n: 2, s: 2 });
    expect((await note()).match(/relay-nodes-platform/g)).toHaveLength(1);
  });

  it("stops, dropping nothing, where both schemas have the table and the portal's isn't fresh", async () => {
    await portal("earlier", true);
    await expect(sql.unsafe(migration)).rejects.toThrow(/nothing is dropped/);
    expect(await where()).toEqual(["platform", "public"]);
  });

  it("stops, dropping nothing, where the portal's copy has nodes", async () => {
    await portal("now", true, 1);
    await expect(
      sql.begin(async (tx) => {
        await tx.unsafe(`update schema_migrations set applied_at = now()`);
        await tx.unsafe(migration);
      }),
    ).rejects.toThrow(/copy of relay_nodes has 1 rows/);
    expect(await where()).toEqual(["platform", "public"]);
  });
});
