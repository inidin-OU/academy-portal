import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSql } from "../src/db/client.js";
import { databaseName } from "./workers.js";

// Local runs only (ACADEMY_TEST_SCHEMA_TEMPLATE=1, which the local test script sets): every worktree tests on a
// database of its own in one shared PostgreSQL, and each run dropped it and applied all migrations again, the same
// work in every session. Now the migrated schema is kept once per set of migrations, and a run with the same
// migrations copies it (PostgreSQL copies the files, seconds instead of minutes). A branch with a new or changed
// migration gets a template of its own on its first run. CI starts from an empty server and doesn't use this.

/** Templates live next to the test databases under this prefix; nothing else is ever dropped by it. */
const PREFIX = "academy_schema_";
/** How many templates stay: the newest ones, enough for main and the branches tested at the same time. */
const KEEP = 6;

export const templatesOn = (env: NodeJS.ProcessEnv = process.env) => env.ACADEMY_TEST_SCHEMA_TEMPLATE === "1";

/** The migrations the setup applies (the same folder as migrate's default). */
export const migrationsDir = (env: NodeJS.ProcessEnv = process.env) =>
  env.MIGRATIONS_DIR ?? fileURLToPath(new URL("../migrations", import.meta.url));

/** The template's name for these migrations and this seed: another file, content or seed gives another name. */
export async function templateName(dir: string, seed: string): Promise<string> {
  const hash = createHash("sha256");
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    hash
      .update(file)
      .update("\0")
      .update(await readFile(join(dir, file)))
      .update("\0");
  }
  hash.update(seed);
  return `${PREFIX}${hash.digest("hex").slice(0, 16)}`;
}

/** The run's database made again as a copy of the template; false when there is no such template yet. */
export async function copyTemplate(databaseUrl: string, template: string): Promise<boolean> {
  const name = databaseName(databaseUrl);
  return withServer(databaseUrl, async (sql) => {
    const [found] = await sql`select 1 as one from pg_database where datname = ${template}`;
    if (!found) return false;
    await sql.unsafe(`drop database if exists ${name} with (force)`);
    try {
      await sql.unsafe(`create database ${name} template ${ident(template)}`);
      return true;
    } catch {
      // Dropped by another run's clean-up in between: migrate as before.
      return false;
    }
  });
}

/** Keeps the run's freshly migrated database as the template, then drops the oldest ones beyond KEEP. */
export async function keepAsTemplate(databaseUrl: string, template: string): Promise<void> {
  const name = databaseName(databaseUrl);
  const own = ident(template);
  await withServer(databaseUrl, async (sql) => {
    try {
      await sql.unsafe(`create database ${own} template ${name}`);
    } catch {
      // Another run made the same template at the same time, or a connection was still open: next run.
    }
    const old = await sql<{ datname: string }[]>`
      select datname from pg_database where starts_with(datname, ${PREFIX}) and datname <> ${own}
      order by oid desc offset ${KEEP - 1}`;
    for (const { datname } of old) {
      // One being copied right now stays (the drop waits for no one and fails); the next run tries again.
      await sql.unsafe(`drop database if exists ${ident(datname)}`).catch(() => {});
    }
  });
}

/** A database name for statements that can't take it as a parameter. */
function ident(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`unexpected database name: ${name}`);
  return name;
}

async function withServer<T>(databaseUrl: string, run: (sql: ReturnType<typeof createSql>) => Promise<T>) {
  const maintenance = new URL(databaseUrl);
  maintenance.pathname = "/postgres";
  const sql = createSql(maintenance.toString(), { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}
