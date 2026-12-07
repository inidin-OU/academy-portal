import postgres from "postgres";

/**
 * The platform's own settings in a worker's database: one set for the whole database, which the files of
 * a worker share for the run (ADR 0360, and since ADR 0538 one after the other in the same modules). A
 * file that saves them as the admin console does (the marketplace's payout settings, the tax rates, a
 * platform setting) would leave them to the files after it, which then read what it saved.
 *
 * Before each file, in its worker (worker-setup.ts), they are read; after it they are put back as they
 * were, only when the file changed them. Rows are taken whole (to_jsonb / jsonb_populate_record), so a
 * column added later is kept without a list here. A person named in them who is gone by then is left
 * out, as the database's `on delete set null` would have done.
 */

const READ = `
  select
    coalesce((select jsonb_agg(to_jsonb(t)) from platform_marketplace t), '[]') as marketplace,
    coalesce((select jsonb_agg(to_jsonb(t) order by t.key) from platform_settings t), '[]') as settings,
    coalesce((select jsonb_agg(to_jsonb(t) order by t.country, t.kind) from marketplace_tax_rates t), '[]') as "taxRates"`;

/** What platform_marketplace, platform_settings and marketplace_tax_rates hold, as JSON text. */
export interface PlatformState {
  marketplace: string;
  settings: string;
  taxRates: string;
}

type Sql = postgres.Sql;

export async function readPlatformState(sql: Sql): Promise<PlatformState> {
  const [row] = await sql.unsafe<{ marketplace: unknown; settings: unknown; taxRates: unknown }[]>(READ);
  return {
    marketplace: JSON.stringify(row!.marketplace),
    settings: JSON.stringify(row!.settings),
    taxRates: JSON.stringify(row!.taxRates),
  };
}

/** Puts back what changed since `before`; returns the tables it put back. */
export async function restorePlatformState(sql: Sql, before: PlatformState): Promise<string[]> {
  const now = await readPlatformState(sql);
  const changed = (Object.keys(before) as (keyof PlatformState)[]).filter((k) => now[k] !== before[k]);
  if (!changed.length) return [];
  await sql.begin(async (tx) => {
    // The rows go as objects: postgres.js serialises a jsonb parameter itself (text would become a JSON string).
    // People who are gone by now (the file deleted them) are left out, as `on delete set null` does.
    const person = `(select a.id from accounts a where a.id = (r.value->>$name)::uuid)`;
    if (changed.includes("marketplace")) {
      await tx.unsafe(`delete from platform_marketplace`);
      await tx.unsafe(
        `insert into platform_marketplace
         select (jsonb_populate_record(null::platform_marketplace, r.value || jsonb_build_object(
           'enabled_by', ${person.replace("$name", "'enabled_by'")},
           'updated_by', ${person.replace("$name", "'updated_by'")}))).*
         from jsonb_array_elements($1::jsonb) r(value)`,
        [JSON.parse(before.marketplace) as never],
      );
    }
    if (changed.includes("settings")) {
      await tx.unsafe(`delete from platform_settings`);
      await tx.unsafe(
        `insert into platform_settings
         select (jsonb_populate_record(null::platform_settings, r.value || jsonb_build_object(
           'updated_by', ${person.replace("$name", "'updated_by'")}))).*
         from jsonb_array_elements($1::jsonb) r(value)`,
        [JSON.parse(before.settings) as never],
      );
    }
    if (changed.includes("taxRates")) {
      await tx.unsafe(`delete from marketplace_tax_rates`);
      await tx.unsafe(
        `insert into marketplace_tax_rates
         select (jsonb_populate_record(null::marketplace_tax_rates, r.value)).* from jsonb_array_elements($1::jsonb) r(value)`,
        [JSON.parse(before.taxRates) as never],
      );
    }
  });
  return changed;
}

/**
 * For worker-setup.ts: reads the state now and returns what puts it back after the file. One small
 * connection per file, one query before and one after; a write only when the file changed something.
 */
export async function keepPlatformState(databaseUrl: string): Promise<() => Promise<string[]>> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {}, idle_timeout: 5 });
  try {
    const before = await readPlatformState(sql);
    return async () => {
      try {
        return await restorePlatformState(sql, before);
      } finally {
        await sql.end({ timeout: 5 });
      }
    };
  } catch (err) {
    await sql.end({ timeout: 5 });
    throw err;
  }
}
