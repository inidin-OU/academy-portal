import { tmpdir } from "node:os";
import { join } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { testWorkers } from "./test/workers.js";
import { platformTimeZone, setProcessZone } from "./src/time/platform-zone.js";

// CI jobs run side by side on one host: each test run keeps its files apart, so one run's
// clean-up never removes another's (test/global-setup.ts empties and removes it).
process.env.ACADEMY_TEST_STORAGE ??= join(tmpdir(), `academy-test-storage-${process.pid}`);
// The same for files waiting for the document reader (src/knowledge/intake.ts).
process.env.ACADEMY_INTAKE_DIR ??= join(tmpdir(), `academy-knowledge-${process.pid}`);
// And the erasure log's copy outside the database (ADR 0316).
process.env.ACADEMY_TEST_ERASURE_LOG ??= join(tmpdir(), `academy-erasure-log-${process.pid}.jsonl`);
// The global set-up runs here, in vitest's own process: Node in the platform zone there too (test/zone-setup.ts).
setProcessZone(process.env.TEST_TZ?.trim() || platformTimeZone());

// Test files run side by side in API_TEST_WORKERS workers, each on its own database (ADR 0360; CI
// sets 4). Without it, one after the other on the given database, as before.
const workers = testWorkers();
// API_TEST_SHUFFLE=<seed>: the files in a mixed order, the same for the same seed, to find a file that
// only passes after another one.
const shuffle = Number(process.env.API_TEST_SHUFFLE) || 0;
// API_TEST_REPORT=<file>: also a JSON report, for scripts/test-impact.mjs check (ADR 0361).
const report = process.env.API_TEST_REPORT;
const ci = !!(process.env.CI || process.env.GITEA_ACTIONS || process.env.GITHUB_ACTIONS);
// A worker runs its test files one after the other in the same modules (isolate: false): the app's ~1,600
// modules are evaluated once per worker instead of once per file, about a third of the suite's time.
// vitest 5 then resets neither the modules nor vi.mock between files, so the files that mock a module of
// ours or of Node's run apart, each in fresh modules. API_TEST_ISOLATE=1 isolates every file, as before.
const ISOLATED = ["test/single-instance.test.ts", "test/student-signup.test.ts", "test/webhook-network.test.ts"];
const shared = process.env.API_TEST_ISOLATE !== "1";
// vitest gives --exclude on the command line to the root only, not to the projects: they take it here
// (scripts/pre-push.conf leaves out the files that need Linux that way).
const cliExclude = process.argv.flatMap((arg, i, all) =>
  arg === "--exclude" ? [all[i + 1]!] : arg.startsWith("--exclude=") ? [arg.slice("--exclude=".length)] : [],
);

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    // zone-setup first, before anything reads a time: Node in the platform zone (or TEST_TZ), ADR 0535.
    // worker-setup before impact-setup: impact-setup must not count anything a worker sets up (ADR 0361).
    setupFiles: ["./test/zone-setup.ts", "./test/worker-setup.ts", "./test/impact-setup.ts"],
    env: {
      NODE_ENV: "test",
      // Synthetic operator for calendar/DST cases; installations default to UTC.
      COMPANY_TIME_ZONE: "Europe/Helsinki",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test",
      REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://localhost:6379/15",
      STORAGE_DIR: process.env.ACADEMY_TEST_STORAGE,
      ERASURE_LOG_FILE: process.env.ACADEMY_TEST_ERASURE_LOG,
      // Tests create organisations by the hundred from one address and invite freely;
      // accounts-abuse.test.ts sets the limits itself.
      SIGNUP_ORGS_PER_IP_HOURLY: "1000000",
      SIGNUP_ORGS_PER_EMAIL_DAILY: "1000000",
      REGISTRATIONS_PER_EMAIL_HOURLY: "1000000",
      INVITE_QUOTA_NEW_ORG_DAYS: "0",
      // Most tests don't answer the age question (ADR 0216); age-policy.test.ts turns it on.
      AGE_POLICY: "off",
    },
    fileParallelism: workers > 1,
    maxWorkers: workers,
    ...(report ? { reporters: ["default", ["json", { outputFile: report }]] } : {}),
    ...(shuffle ? { sequence: { shuffle: { files: true, tests: false }, seed: shuffle } } : {}),
    // In CI up to four portal runs share one runner host, each with API_TEST_WORKERS workers: a case
    // takes two to three times as long there (seen: the 50-editor case 26-28 s instead of 9,
    // other cases past 15 s by turns: staff estimate, labs, Workday). CI gets 45 s; on a developer's
    // machine 15 s stay, so a case that really hangs still shows there.
    testTimeout: ci ? 45_000 : 15_000,
    // The same for set-up and clean-up: createTestApp in a beforeAll took longer than vitest's 10 s
    // there (mascot.test.ts, run 9664). Locally vitest's own 10 s stay.
    hookTimeout: ci ? 45_000 : 10_000,
    projects: [
      {
        extends: true,
        test: { name: "api", isolate: !shared, exclude: [...configDefaults.exclude, ...ISOLATED, ...cliExclude] },
      },
      {
        extends: true,
        test: {
          name: "api-isolated",
          isolate: true,
          include: ISOLATED,
          exclude: [...configDefaults.exclude, ...cliExclude],
        },
      },
    ],
  },
});
