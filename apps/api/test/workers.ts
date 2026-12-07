// Test files run side by side in API_TEST_WORKERS workers (ADR 0360), each on a database and a Redis
// database of its own: the files share global rows (the operator, the marketplace) and sign in from one
// address, so two workers on one database would trip over each other. One worker (the default, and
// what local runs use) keeps the database and Redis database it is given.

/** How many workers this run has: API_TEST_WORKERS, at least 1. */
export function testWorkers(env: NodeJS.ProcessEnv = process.env): number {
  const n = Math.floor(Number(env.API_TEST_WORKERS));
  return Number.isFinite(n) && n > 1 ? Math.min(n, 32) : 1;
}

/** Worker n's database next to the run's: academy_test → academy_w2_test (the name still ends in _test). */
export function workerDatabaseUrl(base: string, n: number): string {
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+_test$/.test(name)) throw new Error(`the test database's name must end in _test: ${name}`);
  url.pathname = `/${name.replace(/_test$/, `_w${n}_test`)}`;
  return url.toString();
}

/** Worker n's Redis database: the run's number plus n - 1 (worker 1 keeps it). */
export function workerRedisUrl(base: string, n: number): string {
  const url = new URL(base);
  const index = Number(url.pathname.replace(/^\//, "") || 0);
  url.pathname = `/${index + n - 1}`;
  return url.toString();
}

/** The database name in a URL (for statements that can't take it as a parameter). */
export function databaseName(url: string): string {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`unexpected database name: ${name}`);
  return name;
}

/**
 * Redis databases a run on a shared developer machine never empties by accident: 13 and 14 are the
 * full test runs', 15 the default of vitest.config.ts (the owner's rule of 18.11.2026; local-test.sh
 * hands out 1–12). CI's Redis is the job's own, thrown away after it.
 */
export const KEPT_REDIS_DATABASES = [13, 14, 15];
/** Redis has 16 databases (0–15) unless started with more. */
export const LAST_REDIS_DATABASE = 15;

/** The database number in a Redis URL (0 without one). */
export const redisDatabase = (url: string) => Number(new URL(url).pathname.replace(/^\//, "") || 0);

const inCi = (env: NodeJS.ProcessEnv) => Boolean(env.CI || env.GITEA_ACTIONS || env.GITHUB_ACTIONS);

/**
 * The Redis URLs a run empties before it starts, one per worker. Guards against accidents, not intent
 * (the owner's rule): outside CI a run without TEST_REDIS_URL stops (the default would empty database
 * 15), and so does one whose workers would reach a kept database by counting on. A TEST_REDIS_URL that
 * names a kept database itself is a full test run's choice: it goes ahead, with a warning (`warn`).
 */
export function redisToEmpty(
  env: NodeJS.ProcessEnv,
  workers: number,
  fallback: string,
  warn: (line: string) => void = (line) => console.warn(line),
): string[] {
  const base = env.TEST_REDIS_URL ?? fallback;
  const urls = Array.from({ length: workers }, (_, i) => workerRedisUrl(base, i + 1));
  if (inCi(env)) return urls;
  if (!env.TEST_REDIS_URL)
    throw new Error(
      `TEST_REDIS_URL is not set: the tests empty their Redis database, and the default (${redisDatabase(fallback)}) is kept. ` +
        "Give one of your own, e.g. TEST_REDIS_URL=redis://localhost:6379/1 (local-test.sh does)",
    );
  const named = redisDatabase(base);
  const numbers = urls.map(redisDatabase);
  const last = numbers.at(-1)!;
  if (last > LAST_REDIS_DATABASE)
    throw new Error(
      `the workers would need Redis databases up to ${last}, past ${LAST_REDIS_DATABASE} (Redis has 16): ` +
        `TEST_REDIS_URL ${named} with ${workers} workers; start lower, or with fewer workers`,
    );
  const kept = numbers.filter((n) => KEPT_REDIS_DATABASES.includes(n));
  // A base in 13–15 is a full test run's choice, its workers' databases with it; a base below that
  // reaching into them by counting on is an accident.
  if (!KEPT_REDIS_DATABASES.includes(named)) {
    if (kept.length)
      throw new Error(
        `the workers would empty Redis database ${kept.join(", ")}, kept for the full test runs ` +
          `(TEST_REDIS_URL ${named}, ${workers} workers): start lower, or with fewer workers`,
      );
    return urls;
  }
  warn(
    `!!! TEST_REDIS_URL names Redis database ${named}, kept for the full test runs: this run empties ${kept.join(", ")}. ` +
      "Meant for a full test run only.",
  );
  return urls;
}
