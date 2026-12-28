import { readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import { createSql } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { copyTemplate, keepAsTemplate, migrationsDir, templateName, templatesOn } from "./schema-template.js";
import { databaseName, redisToEmpty, testWorkers, workerDatabaseUrl } from "./workers.js";

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test";
// CI's own Redis; outside CI the run must name one (redisToEmpty), so this default is never emptied there.
const REDIS_URL = "redis://localhost:6379/15";

/** The tests' operator: complete, so contracts can be accepted; no real company's data. */
export const TEST_OPERATOR = `
  insert into platform_operator (id, operation_mode, product_name, company_name, address, registration_number, representative, email, phone,
    privacy_contact, governing_law, courts, website_url, website_label, source_code_url, dpa_sub_processors, dpa_measures)
  values (true, 'saas', 'Test Academy', 'Test Operator Ltd', E'1 Test Street\\n10115 Berlin\\nGermany', 'HRB 1', 'Tess Operator, director',
    'privacy@operator.test', '+49 30 1', 'Tess Operator, privacy@operator.test', 'German law', 'the courts of Berlin',
    'https://www.operator.test', 'www.operator.test', 'https://git.example.org/test/academy',
    '[{"name": "Test Hosting GmbH, Berlin", "service": "Hosting", "location": "EU (Germany)", "when": "Always"}]',
    '{"3": "Daily backups.", "4": "Yearly reviews.", "8": "Certified data centre.", "11": "Changes through tests.", "12": "None."}')
  on conflict (id) do nothing`;

/**
 * The console's support team and ticket assignments (ADR 0450), empty: tables in place of its view.
 * Its mail settings and its mail server's state (its migrations 0014 and 0015, ADR 0452, 0455): empty,
 * so the tests' mailer keeps every message in memory unless a test saves a row (mail-settings.test.ts).
 */
export const CONSOLE_STAND_INS = `
  create table if not exists support_team (staff_id uuid primary key, email text not null, name text not null default '');
  create table if not exists ticket_assignments (ticket_id uuid primary key, staff_id uuid not null, assigned_at timestamptz not null default now());
  create table if not exists mail_settings (id boolean primary key default true check (id), route text not null check (route in ('smtp', 'm365')),
    smtp_host text, smtp_port integer, smtp_tls text check (smtp_tls in ('implicit', 'starttls', 'none')), smtp_user text, smtp_password bytea, m365_tenant_id text, m365_client_id text, m365_client_secret bytea, m365_sender text, from_address text not null,
    from_name text not null default '', reply_domain text, replies_by_email boolean not null default false, inbound_authserv_id text, updated_by uuid,
    updated_at timestamptz not null default now());
  -- The operator's addresses the console keeps (its migration 0025): empty, so the configuration's hold.
  alter table platform_operator add column if not exists contact_email text, add column if not exists security_contact text;
  -- What this API reports of the malware scanner (the console's migration 0023, ADR 0468): its alarm reads it.
  create schema if not exists platform;
  -- The platform's sign-in apps (the console's migration 0027): empty, so the configuration's hold.
  create table if not exists platform.platform_oauth_apps (provider text primary key, client_id text not null,
    client_secret bytea not null, tenant text, updated_by uuid, updated_at timestamptz not null default now());
  create table if not exists platform.service_state (host text not null check (char_length(host) between 1 and 253),
    service text not null check (service ~ '^[a-z][a-z_]{0,39}$'), state text not null check (state in ('ok', 'off', 'down')),
    since timestamptz not null default now(), updated_at timestamptz not null default now(), primary key (host, service));
  -- The RTC targets the console sets (its migration 0026, ADR 0477), empty: rtc-targets.test.ts fills them.
  create table if not exists platform.rtc_targets (id uuid primary key default gen_random_uuid(), kind text not null,
    name text not null unique, urls text[] not null, api_url text, api_key text, username text, secret bytea,
    deployment text not null default 'standalone', state text not null default 'active', region text, note text not null default '',
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid,
    probed_at timestamptz, probe_ok boolean, probe_ms integer, probe_error text, probe_rooms integer, probe_participants integer);`;

/**
 * Resets the dedicated test database and Redis logical DB, then applies all migrations. With several
 * workers (ADR 0360) each gets a copy of the migrated database (PostgreSQL copies the template's files,
 * much faster than migrating again) and the next Redis database.
 */
export default async function setup() {
  const workers = testWorkers();
  // Checked first: a run that would empty a kept Redis database stops before it touches anything.
  const redisUrls = redisToEmpty(process.env, workers, REDIS_URL);
  if (!/_test(\?|$)/.test(new URL(DATABASE_URL).pathname + "")) {
    throw new Error(`refusing to reset a non-test database: ${DATABASE_URL}`);
  }
  // The console's ticket system (ADR 0457): its functions, and the ticket tables in its schema
  // `platform`, as on a server after its database setup moved them.
  const consoleTickets = await readFile(fileURLToPath(new URL("./console-tickets.sql", import.meta.url)), "utf8");
  // The console's tables of the platform's AI and knowledge providers (ADR 0467), empty: the platform's rows are theirs.
  const consoleAi = await readFile(fileURLToPath(new URL("./console-ai.sql", import.meta.url)), "utf8");
  // The console's log of total AI outages and the portal's report into it (ADR 0547).
  const consoleOutages = await readFile(fileURLToPath(new URL("./console-ai-outages.sql", import.meta.url)), "utf8");
  // The console's store of error events and the portal's report into it (ADR 0667).
  const consoleEvents = await readFile(fileURLToPath(new URL("./console-ops-events.sql", import.meta.url)), "utf8");
  // The console's mail log and the portal's entries into it (ADR 0668); after the events, which it reports into.
  const consoleMailLog = await readFile(fileURLToPath(new URL("./console-mail-log.sql", import.meta.url)), "utf8");
  // Locally the migrated schema is shared between worktrees (schema-template.ts); otherwise migrate here.
  const template = templatesOn()
    ? await templateName(
        migrationsDir(),
        CONSOLE_STAND_INS +
          TEST_OPERATOR +
          consoleTickets +
          consoleAi +
          consoleOutages +
          consoleEvents +
          consoleMailLog,
      )
    : undefined;
  if (template && (await copyTemplate(DATABASE_URL, template))) {
    console.log(`test database copied from ${template}`);
  } else {
    const sql = createSql(DATABASE_URL, { max: 1 });
    try {
      await sql`drop schema if exists public cascade`;
      // The console's schema of an earlier run goes too: the portal's migration 0495 drops its own fresh
      // ticket tables wherever `platform` has them already.
      await sql`drop schema if exists platform cascade`;
      await sql`create schema public`;
      await migrate(sql);
      // The console's support team and its ticket assignments, as the console publishes them in its schema
      // `platform` (ADR 0450): stand-ins the tests fill themselves (tickets.test.ts, ticket-mail.test.ts).
      await sql.unsafe(CONSOLE_STAND_INS);
      await sql.unsafe(consoleTickets);
      await sql.unsafe(consoleAi);
      await sql.unsafe(consoleOutages);
      await sql.unsafe(consoleEvents);
      await sql.unsafe(consoleMailLog);
      await sql`select set_config('search_path', 'public, platform', false)`;
      // A complete operator (ADR 0269), so organisations can accept their contracts as in production;
      // operator.test.ts changes it and puts it back.
      await sql.unsafe(TEST_OPERATOR);
    } finally {
      await sql.end();
    }
    if (template) await keepAsTemplate(DATABASE_URL, template);
  }
  // The console's schema on the search path, as the portal's role has it on a server; also in a copy
  // (a database's settings don't come with its template).
  const settings = createSql(DATABASE_URL, { max: 1 });
  try {
    await settings.unsafe(`alter database ${databaseName(DATABASE_URL)} set search_path = public, platform`);
    // The operator must supply its own model catalogue; test models are added only by their cases.
    const [catalog] = await settings<{ count: number }[]>`select count(*)::int as count from companion_models`;
    if (catalog?.count !== 0) throw new Error("Public migrations must leave the model catalogue empty");
  } finally {
    await settings.end();
  }
  const storage = process.env.ACADEMY_TEST_STORAGE ?? join(tmpdir(), "academy-test-storage");
  await rm(storage, { recursive: true, force: true });
  if (workers > 1) await copyForWorkers(workers);
  for (const url of redisUrls) {
    const redis = new Redis(url);
    try {
      // Redis has 16 databases unless started with more: "DB index is out of range" means the run's
      // number plus the workers goes past them (CI starts at 1).
      await redis.flushdb();
    } finally {
      redis.disconnect();
    }
  }
  const intake = process.env.ACADEMY_INTAKE_DIR;
  const erasureLog = process.env.ACADEMY_TEST_ERASURE_LOG;
  if (erasureLog) await rm(erasureLog, { force: true });
  // This run's files go when it ends.
  return async () => {
    for (const suffix of suffixes(workers)) {
      await rm(storage + suffix, { recursive: true, force: true });
      if (intake) await rm(intake + suffix, { recursive: true, force: true });
      if (erasureLog) await rm(erasureLog.replace(/(\.jsonl)?$/, `${suffix}$1`), { force: true });
    }
  };
}

/** The folder suffixes the workers use (worker-setup.ts): none with one worker. */
const suffixes = (workers: number) => (workers > 1 ? Array.from({ length: workers }, (_, i) => `-w${i + 1}`) : [""]);

/** One database per worker, copied from the migrated one; the copies of an earlier run go first. */
async function copyForWorkers(workers: number) {
  const template = databaseName(DATABASE_URL);
  const maintenance = new URL(DATABASE_URL);
  maintenance.pathname = "/postgres";
  const sql = createSql(maintenance.toString(), { max: 1 });
  try {
    for (let n = 1; n <= workers; n++) {
      const name = databaseName(workerDatabaseUrl(DATABASE_URL, n));
      await sql.unsafe(`drop database if exists ${name} with (force)`);
      await sql.unsafe(`create database ${name} template ${template}`);
      // A database's settings don't come with its template: the console's schema on the path again.
      await sql.unsafe(`alter database ${name} set search_path = public, platform`);
    }
  } finally {
    await sql.end();
  }
}
