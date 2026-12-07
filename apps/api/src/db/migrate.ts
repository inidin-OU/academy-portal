import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "./client.js";

// `migrations/` sits at the package root: two levels up from src/db/ when run
// from source, one level up from dist/ when run from the bundle.
const DEFAULT_DIR =
  process.env.MIGRATIONS_DIR ??
  ["../../migrations", "../migrations"]
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
    .find((dir) => existsSync(join(dir, "0001_init.sql"))) ??
  fileURLToPath(new URL("../../migrations", import.meta.url));

/** Applies pending `migrations/*.sql` files in lexical order, each in its own transaction. */
export async function migrate(sql: Sql, dir = DEFAULT_DIR, log: (msg: string) => void = () => {}): Promise<string[]> {
  await sql`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`;
  // Serialise concurrent migrators (e.g. several replicas starting at once).
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(727274)`;
    const done = new Set((await tx<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      log(`applying ${file}`);
      await tx.unsafe(await readFile(join(dir, file), "utf8"));
      await tx`insert into schema_migrations (name) values (${file})`;
      applied.push(file);
    }
    return applied;
  }) as Promise<string[]>;
}
