import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The contract step of wave 3 (ADR 0467): migration 0508 removes the platform's old rows (tenant_id null) from the nine mixed
 * tables, once the console's copy has them. Seeded rows with sealed columns in both layers: the copy carries every row 1:1 (counts and
 * values before and after, compared as text, the sealed keys byte for byte), the organisations' rows are not touched, and a row the
 * console's table lacks stops everything with nothing deleted. Each case on a database of its own, as the migration meets it.
 */
const migration = readFileSync(
  fileURLToPath(new URL("../migrations/0508_platform_ai_old_rows_removed.sql", import.meta.url)),
  "utf8",
);
const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test");
const name = `${base.pathname.slice(1).replace(/_test$/, "")}_ai3c_test`;
const at = (db: string) => {
  const u = new URL(base.href);
  u.pathname = `/${db}`;
  return u.href;
};
let sql: postgres.Sql;
const notices: string[] = [];
const NINE = [
  "ai_connections",
  "ai_models",
  "ai_scope_settings",
  "ai_task_routes",
  "ai_task_efforts",
  "ai_cost_estimates",
  "knowledge_providers",
  "knowledge_provider_calls",
  "live_provider_approvals",
];
const ORG = "00000000-0000-4000-8000-0000000000f0";

/** The columns the migration looks at and the ones that carry values worth comparing (the sealed ones); keys among the tables as in the real schema. */
const ddl = (schema: string) => `
  create table ${schema}.ai_connections (id uuid primary key, tenant_id uuid, name text not null, api_key text, key_hint text, monthly_budget_eur numeric(10,2), checked_at timestamptz);
  create table ${schema}.ai_models (id uuid primary key, connection_id uuid not null references ${schema}.ai_connections (id) on delete cascade, tenant_id uuid, role text not null, model text not null, input_price numeric(10,4));
  create table ${schema}.ai_scope_settings (tenant_id uuid, enabled boolean not null default true);
  create table ${schema}.ai_task_routes (id uuid primary key, tenant_id uuid, purpose text not null, position smallint not null, connection_id uuid not null references ${schema}.ai_connections (id) on delete cascade);
  create table ${schema}.ai_task_efforts (id uuid primary key, tenant_id uuid, purpose text not null, effort text not null);
  create table ${schema}.ai_cost_estimates (id uuid primary key, tenant_id uuid, kind text not null, eur numeric(12,4) not null, detail jsonb not null default '{}');
  create table ${schema}.knowledge_providers (id uuid primary key, tenant_id uuid, name text not null, secret text, duties text[] not null default '{}');
  create table ${schema}.knowledge_provider_calls (provider_id uuid not null references ${schema}.knowledge_providers (id) on delete cascade, tenant_id uuid, at timestamptz not null default now(), cost_eur numeric(10,4) not null default 0, hits int not null default 0);
  create table ${schema}.live_provider_approvals (id uuid primary key, tenant_id uuid, provider text not null, mode text not null, legal_basis text not null, review_on date);`;

const rows = (schema: string) => `
  insert into ${schema}.ai_connections values
    ('00000000-0000-4000-8000-0000000000a1', null, 'OpenAI', 'Q0sxAQEBAQEBAQEBAQEBpUCAeCcHqgL+ASiF6ucHq/0V4BdzOmph5wYn', 'sk-ope…6789', 50, '2026-11-20 10:00+00'),
    ('00000000-0000-4000-8000-0000000000a2', null, 'Own server', null, null, null, null);
  insert into ${schema}.ai_models values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1', null, 'standard', 'gpt-5', 1.25);
  insert into ${schema}.ai_scope_settings values (null, true);
  insert into ${schema}.ai_task_routes values ('00000000-0000-4000-8000-0000000000e1', null, 'chat.default', 0, '00000000-0000-4000-8000-0000000000a1');
  insert into ${schema}.ai_task_efforts values ('00000000-0000-4000-8000-000000000a01', null, 'chat.companion', 'max');
  insert into ${schema}.ai_cost_estimates values ('00000000-0000-4000-8000-000000000b01', null, 'kit_block', 0.8412, '{"parts": [1, 2.5]}');
  insert into ${schema}.knowledge_providers values ('00000000-0000-4000-8000-000000000c01', null, 'Lexicon', 'Q0sxAQEBAQEBAQEBAQEBsecretbase64==', '{Name the source,"Say, if asked"}');
  insert into ${schema}.knowledge_provider_calls values
    ('00000000-0000-4000-8000-000000000c01', null, '2026-11-20 10:00+00', 0.0125, 3), ('00000000-0000-4000-8000-000000000c01', null, '2026-11-20 10:00+00', 0.0125, 3);
  insert into ${schema}.live_provider_approvals values ('00000000-0000-4000-8000-000000000d01', null, 'openai', 'live_conversation', 'Art. 6(1)(b)', '2027-06-30');`;

/** An organisation's rows in `public`, which the step must not touch. */
const orgRows = `
  insert into public.ai_connections values ('00000000-0000-4000-8000-0000000000b1', '${ORG}', 'Their OpenAI', 'enc:v1:theirs', 'sk-the…1234', null, now());
  insert into public.ai_models values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b1', '${ORG}', 'standard', 'gpt-5', 2);
  insert into public.ai_scope_settings values ('${ORG}', true);
  insert into public.ai_task_routes values ('00000000-0000-4000-8000-0000000000f1', '${ORG}', 'chat.default', 0, '00000000-0000-4000-8000-0000000000b1');
  insert into public.ai_task_efforts values ('00000000-0000-4000-8000-000000000a02', '${ORG}', 'chat.default', 'low');
  insert into public.ai_cost_estimates values ('00000000-0000-4000-8000-000000000b02', '${ORG}', 'kit_block', 1.5, '{}');
  insert into public.knowledge_providers values ('00000000-0000-4000-8000-000000000c03', '${ORG}', 'Their source', 'enc:v1:theirs', '{}');
  insert into public.knowledge_provider_calls values ('00000000-0000-4000-8000-000000000c03', '${ORG}', '2026-11-22 11:00+00', 0, 1);
  insert into public.live_provider_approvals values ('00000000-0000-4000-8000-000000000d02', '${ORG}', 'openai', 'live_conversation', 'Their basis', null);`;

const dump = (schema: string, table: string, where = "true") =>
  sql.unsafe(`select t::text as row from ${schema}.${table} t where ${where} order by 1`);
const count = async (schema: string, table: string, where = "true") =>
  (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${schema}.${table} where ${where}`))[0]!.n;

/** The portal before the contract step with its platform rows, and the console's copy of them (as the console's setup leaves it). */
async function layers(opts: { copy: boolean }): Promise<void> {
  await sql.unsafe(`
    drop schema if exists platform cascade; drop schema if exists public cascade; create schema public;
    ${ddl("public")} ${rows("public")} ${orgRows}`);
  if (opts.copy) await sql.unsafe(`create schema platform; ${ddl("platform")} ${rows("platform")}`);
}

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
  await server.end();
});

describe("the contract step of wave 3: the platform's old rows of the nine tables", () => {
  it("is a contract migration that names the nine tables to back up", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- deploy: contract/);
    expect(migration).toMatch(new RegExp(`^-- backup before: ${NINE.join(" ")}$`, "m"));
  });

  it("removes the platform's old rows and nothing else, after the copy carried every row 1:1", async () => {
    await layers({ copy: true });
    // The copy is the same rows, value for value: the sealed keys, the numbers, the arrays, the jsonb, the dates, the duplicate call rows.
    for (const t of NINE) expect(await dump("platform", t), t).toEqual(await dump("public", t, "t.tenant_id is null"));
    const platformBefore = Object.fromEntries(
      await Promise.all(NINE.map(async (t) => [t, await dump("platform", t)] as const)),
    );
    const orgBefore = Object.fromEntries(
      await Promise.all(NINE.map(async (t) => [t, await dump("public", t, "t.tenant_id is not null")] as const)),
    );
    const oldCounts = Object.fromEntries(
      await Promise.all(NINE.map(async (t) => [t, await count("public", t, "tenant_id is null")] as const)),
    );
    expect(oldCounts).toEqual({
      ai_connections: 2,
      ai_models: 1,
      ai_scope_settings: 1,
      ai_task_routes: 1,
      ai_task_efforts: 1,
      ai_cost_estimates: 1,
      knowledge_providers: 1,
      knowledge_provider_calls: 2,
      live_provider_approvals: 1,
    });
    notices.length = 0;
    await sql.unsafe(migration);
    for (const t of NINE) {
      expect(await count("public", t, "tenant_id is null"), t).toBe(0);
      // The organisations' rows: as they were. The console's rows: as they were, equal to what the old ones held.
      expect(await dump("public", t), t).toEqual(orgBefore[t]);
      expect(await dump("platform", t), t).toEqual(platformBefore[t]);
    }
    const said = notices.join("\n");
    expect(said).toContain('"ai_connections": 2');
    expect(said).toContain("removed (11 rows");
    // Run again: nothing left to remove, nothing to say but that.
    await sql.unsafe(migration);
    for (const t of NINE) expect(await dump("public", t), t).toEqual(orgBefore[t]);
  });

  // The server's order (an update once failed on it): the console's copy needs this update's 0503, so it comes after this migration.
  // Then nothing is deleted here and the update goes on; the console's --db-setup removes the old rows after its copy.
  it("deletes nothing and lets the update go on when the console's table lacks a platform row (by id)", async () => {
    await layers({ copy: true });
    await sql.unsafe(`delete from platform.ai_models`);
    notices.length = 0;
    await sql.unsafe(migration);
    expect(notices.join("\n")).toMatch(
      /public\.ai_models has 1 platform rows that platform\.ai_models does not have yet: nothing is deleted here/,
    );
    for (const t of NINE) expect(await count("public", t, "tenant_id is null"), t).toBeGreaterThan(0);
  });

  it("deletes nothing when a table without an id has fewer rows in the console's table (the calls)", async () => {
    await layers({ copy: true });
    await sql.unsafe(
      `delete from platform.knowledge_provider_calls where ctid = (select ctid from platform.knowledge_provider_calls limit 1)`,
    );
    notices.length = 0;
    await sql.unsafe(migration);
    expect(notices.join("\n")).toMatch(
      /public\.knowledge_provider_calls has 1 platform rows that platform\.knowledge_provider_calls does not have yet/,
    );
    expect(await count("public", "knowledge_provider_calls", "tenant_id is null")).toBe(2);
    expect(await count("public", "ai_connections", "tenant_id is null")).toBe(2);
  });

  it("deletes nothing when the console's tables are not there at all, or are made but still empty", async () => {
    await layers({ copy: false });
    notices.length = 0;
    await sql.unsafe(migration);
    expect(notices.join("\n")).toMatch(/platform\.\w+ is not there \(the console's migration 0022 has not run\)/);
    for (const t of NINE) expect(await count("public", t, "tenant_id is null"), t).toBeGreaterThan(0);
    await sql.unsafe(`create schema platform; ${ddl("platform")}`);
    notices.length = 0;
    await sql.unsafe(migration);
    expect(notices.join("\n")).toMatch(/does not have yet: nothing is deleted here/);
    expect(await count("public", "ai_connections", "tenant_id is null")).toBe(2);
  });

  it("stops while a foreign key of the usage rows or the learners' voices still names the old providers (migration 0503 drops them)", async () => {
    await layers({ copy: true });
    await sql.unsafe(`
      create table public.accounts (id uuid primary key);
      create table public.account_voices (account_id uuid references public.accounts (id), connection_id uuid not null,
        constraint account_voices_connection_id_fkey foreign key (connection_id) references public.ai_connections (id) on delete cascade)`);
    await expect(sql.unsafe(migration)).rejects.toThrow(
      /a foreign key to ai_connections or ai_models that migration 0503 drops is still there/,
    );
    expect(await count("public", "ai_connections", "tenant_id is null")).toBe(2);
  });

  it("on a new database (every migration in one transaction) removes the seeds without the console's tables, on an older one it keeps them", async () => {
    const migrations = (when: string) =>
      `create table public.schema_migrations (name text primary key, applied_at timestamptz not null default now());
       insert into public.schema_migrations (name, applied_at) select 'm' || g, ${when} from generate_series(1, 3) g;`;
    const fresh = async (when: string) => {
      await sql.unsafe(
        `drop schema if exists platform cascade; drop schema if exists public cascade; create schema public; ${ddl("public")} ${orgRows}`,
      );
      await sql.unsafe(`insert into public.ai_scope_settings values (null, false)`);
      await sql.begin(async (tx) => {
        await tx.unsafe(migrations(when));
        await tx.unsafe(migration);
      });
    };
    await fresh("now()");
    expect(await count("public", "ai_scope_settings", "tenant_id is null")).toBe(0);
    expect(await count("public", "ai_scope_settings", "tenant_id is not null")).toBe(1);
    expect(await count("public", "ai_connections")).toBe(1);
    notices.length = 0;
    await fresh("now() - interval '3 days'");
    expect(notices.join("\n")).toMatch(/platform.ai_scope_settings is not there/);
    expect(await count("public", "ai_scope_settings", "tenant_id is null")).toBe(1);
  });

  it("does nothing on a database with no platform rows and no console schema (a new installation, the tests)", async () => {
    await sql.unsafe(
      `drop schema if exists platform cascade; drop schema if exists public cascade; create schema public; ${ddl("public")} ${orgRows}`,
    );
    const before = await dump("public", "ai_connections");
    await sql.unsafe(migration);
    expect(await dump("public", "ai_connections")).toEqual(before);
    expect(await count("public", "knowledge_provider_calls")).toBe(1);
  });
});
