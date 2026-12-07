// Runs before each test file, in its worker: points the file at its worker's database, Redis database
// and folders (ADR 0360). With one worker it changes nothing. The run's own values stay in the
// ACADEMY_TEST_BASE_* variables, so a worker that runs several files never adds a second suffix.
import { afterAll } from "vitest";
import { clearLoopbackLimits } from "./address-limits.js";
import { keepPlatformState } from "./platform-state.js";
import { testWorkers, workerDatabaseUrl, workerRedisUrl } from "./workers.js";

const workers = testWorkers();
if (workers > 1) {
  const n = Number(process.env.VITEST_POOL_ID);
  if (!Number.isInteger(n) || n < 1 || n > workers) {
    throw new Error(
      `worker ${process.env.VITEST_POOL_ID} has no database: the run made ${workers} (API_TEST_WORKERS; don't pass --maxWorkers)`,
    );
  }
  const env = process.env;
  env.ACADEMY_TEST_BASE_DATABASE_URL ??= env.DATABASE_URL;
  env.ACADEMY_TEST_BASE_REDIS_URL ??= env.REDIS_URL;
  env.ACADEMY_TEST_BASE_STORAGE ??= env.STORAGE_DIR;
  env.ACADEMY_TEST_BASE_INTAKE ??= env.ACADEMY_INTAKE_DIR;
  env.ACADEMY_TEST_BASE_ERASURE_LOG ??= env.ERASURE_LOG_FILE;
  env.DATABASE_URL = workerDatabaseUrl(env.ACADEMY_TEST_BASE_DATABASE_URL!, n);
  env.REDIS_URL = workerRedisUrl(env.ACADEMY_TEST_BASE_REDIS_URL!, n);
  env.STORAGE_DIR = `${env.ACADEMY_TEST_BASE_STORAGE}-w${n}`;
  if (env.ACADEMY_TEST_BASE_INTAKE) env.ACADEMY_INTAKE_DIR = `${env.ACADEMY_TEST_BASE_INTAKE}-w${n}`;
  if (env.ACADEMY_TEST_BASE_ERASURE_LOG)
    env.ERASURE_LOG_FILE = env.ACADEMY_TEST_BASE_ERASURE_LOG.replace(/(\.jsonl)?$/, `-w${n}$1`);
}

// Each file starts with the limits per address at zero for 127.0.0.1, in its worker's Redis database:
// the files before it in this worker must not have used them up (address-limits.ts).
await clearLoopbackLimits(process.env.REDIS_URL!);

// The platform's own settings (marketplace, platform settings, tax rates) go back after each file as they
// were before it (platform-state.ts): a file that saves them as the admin console does must not leave
// them to the files after it in this worker. The file's own afterAll runs first (hooks run as a stack).
const putBack = await keepPlatformState(process.env.DATABASE_URL!);
afterAll(async () => {
  await putBack();
});

// No real network from tests (ADR 0518): after the URLs above are final, so their hosts count as ours.
await import("./network-guard.js");
