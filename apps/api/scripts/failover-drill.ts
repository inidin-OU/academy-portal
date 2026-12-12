/**
 * Regional failover drill (HLD §21 runbooks, §19 targets: RPO ≤ 5 min,
 * RTO ≤ 1 h; Phase 6 exit criterion).
 *
 *   sudo tsx scripts/failover-drill.ts [--sync] [--detect-ms 5000]
 *
 * Builds a throwaway PostgreSQL primary ("home region") and a streaming
 * standby ("DR region"), runs the real API against both through a multi-host
 * connection string (target_session_attrs=read-write), and drives continuous
 * writes. Then the primary is killed without warning, the standby is promoted
 * after a detection delay (what Patroni / a managed database's failover does),
 * and the drill measures:
 *   RTO: from the failure to the first write the API accepts again;
 *   RPO: writes the API had acknowledged that the promoted standby lacks.
 * The API is not restarted or reconfigured: it reconnects on its own.
 *
 * Needs root (it runs PostgreSQL as the postgres user) and the PostgreSQL 18
 * server binaries. Uses ports 5442/5443/4100 and Redis DB 14.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, appendFileSync, chownSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { migrate } from "../src/db/migrate.js";

// The image's own major (root-tests.Dockerfile, PG_MAJOR), 18 where it says none.
const BIN = `/usr/lib/postgresql/${process.env.PG_MAJOR || "18"}/bin`;
const ROOT = "/tmp/academy-drill";
const PRIMARY = { dir: join(ROOT, "primary"), port: 5442 };
const STANDBY = { dir: join(ROOT, "standby"), port: 5443 };
const API_PORT = 4100;
const API = `http://127.0.0.1:${API_PORT}`;
const args = process.argv.slice(2);
const SYNC = args.includes("--sync");
const detectAt = args.indexOf("--detect-ms");
const DETECT_MS = detectAt >= 0 ? Number(args[detectAt + 1]) : 5000;
if (!Number.isFinite(DETECT_MS) || DETECT_MS < 0) throw new Error("--detect-ms takes a number of milliseconds");
const LOAD_BEFORE_MS = 5000;
const WRITERS = 8;

const now = () => Date.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (msg: string) => console.log(`[${new Date().toISOString().slice(11, 23)}] ${msg}`);

function asPostgres(cmd: string, argv: string[]) {
  return execFileSync("runuser", ["-u", "postgres", "--", join(BIN, cmd), ...argv], { stdio: "pipe" }).toString();
}

function setup() {
  rmSync(ROOT, { recursive: true, force: true });
  mkdirSync(ROOT, { recursive: true });
  chownSync(
    ROOT,
    Number(execFileSync("id", ["-u", "postgres"]).toString()),
    Number(execFileSync("id", ["-g", "postgres"]).toString()),
  );
  asPostgres("initdb", ["-D", PRIMARY.dir, "-U", "academy", "--auth=trust", "-E", "UTF8"]);
  appendFileSync(
    join(PRIMARY.dir, "postgresql.conf"),
    [
      `port = ${PRIMARY.port}`,
      "listen_addresses = '127.0.0.1'",
      `unix_socket_directories = '${ROOT}'`,
      "wal_level = replica",
      "max_wal_senders = 5",
      "hot_standby = on",
      "",
    ].join("\n"),
  );
  appendFileSync(
    join(PRIMARY.dir, "pg_hba.conf"),
    "host replication all 127.0.0.1/32 trust\nhost all all 127.0.0.1/32 trust\n",
  );
  asPostgres("pg_ctl", ["-D", PRIMARY.dir, "-l", join(ROOT, "primary.log"), "-w", "start"]);
}

async function startStandby() {
  asPostgres("pg_basebackup", [
    "-h",
    "127.0.0.1",
    "-p",
    String(PRIMARY.port),
    "-U",
    "academy",
    "-D",
    STANDBY.dir,
    "-R",
    "-X",
    "stream",
    "-c",
    "fast",
  ]);
  // Same config file as the primary; only the port differs.
  appendFileSync(join(STANDBY.dir, "postgresql.auto.conf"), `port = ${STANDBY.port}\n`);
  asPostgres("pg_ctl", ["-D", STANDBY.dir, "-l", join(ROOT, "standby.log"), "-w", "start"]);
  if (SYNC) {
    // Synchronous mode (only once the standby streams, or every commit would wait for it):
    // a commit is acknowledged only after the standby has it.
    const primary = postgres(`postgres://academy@127.0.0.1:${PRIMARY.port}/postgres`, { onnotice: () => {}, max: 1 });
    await primary`alter system set synchronous_standby_names = '*'`;
    await primary`select pg_reload_conf()`;
    await primary.end();
  }
}

function startApi(): ChildProcess {
  const dist = fileURLToPath(new URL("../dist/main.js", import.meta.url));
  if (!existsSync(dist)) throw new Error("build the API first: pnpm --filter @academy/api build");
  const api = spawn("node", [dist], {
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(API_PORT),
      DATABASE_URL: `postgres://academy@127.0.0.1:${PRIMARY.port},127.0.0.1:${STANDBY.port}/academy?target_session_attrs=read-write`,
      REDIS_URL: "redis://localhost:6379/14",
      LOG_LEVEL: "error",
      MEDIA_WORKERS: "0",
      LAB_WORKERS: "0",
      STORAGE_DIR: join(ROOT, "storage"),
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  return api;
}

async function waitFor(fn: () => Promise<boolean>, timeoutMs: number) {
  const until = now() + timeoutMs;
  while (now() < until) {
    if (await fn().catch(() => false)) return true;
    await sleep(100);
  }
  return false;
}

/** The drill's shared state: the writers record into it and read `stop` and the failure times as they change. */
interface Drill {
  acked: { id: string; at: number }[];
  failures: number[];
  stop: boolean;
  failedAt: number;
  killedAt: number;
  firstWriteAfterFailure: number;
}

/** The primary with the schema, the standby, the API, and an organisation whose owner writes. */
async function prepare(): Promise<{ api: ChildProcess; owner: { token: string } }> {
  log(`setting up primary :${PRIMARY.port} (${SYNC ? "synchronous" : "asynchronous"} replication)`);
  setup();
  const admin = postgres(`postgres://academy@127.0.0.1:${PRIMARY.port}/postgres`, { onnotice: () => {} });
  await admin`create database academy`;
  await admin.end();
  const migrator = postgres(`postgres://academy@127.0.0.1:${PRIMARY.port}/academy`, { onnotice: () => {}, max: 1 });
  await migrate(migrator as never);
  await migrator.end();
  log(`starting standby :${STANDBY.port} from a base backup`);
  await startStandby();

  log("starting the API with a multi-host connection string");
  const api = startApi();
  if (!(await waitFor(async () => (await fetch(`${API}/readyz`)).ok, 20_000))) throw new Error("API did not start");

  const slug = `drill-${Date.now().toString(36)}`;
  const post = async (path: string, body: unknown) =>
    (
      await fetch(`${API}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json();
  // The organisation is made by the email's link (ADR 0422); the development API hands the token back.
  const asked = (await post("/v1/tenants", {
    tenantName: "Failover drill",
    tenantSlug: slug,
    ownerName: "Drill",
    ownerEmail: `drill@${slug}.test`,
  })) as { devConfirmToken: string };
  const owner = (await post("/v1/tenants/confirm", { token: asked.devConfirmToken })) as { token: string };
  return { api, owner };
}

/** One writer: creates courses as fast as the API accepts them and records what was acknowledged. */
async function writer(d: Drill, token: string, w: number): Promise<void> {
  let n = 0;
  while (!d.stop) {
    // Only requests that start after the failure count towards recovery.
    const startedAt = now();
    try {
      const res = await fetch(`${API}/v1/courses`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: `Drill ${w}-${n++}`, summary: "" }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 201) {
        const at = now();
        d.acked.push({ id: ((await res.json()) as { course: { id: string } }).course.id, at });
        if (d.killedAt && !d.firstWriteAfterFailure && startedAt > d.killedAt) d.firstWriteAfterFailure = at;
      } else {
        d.failures.push(now());
        await sleep(50);
      }
    } catch {
      d.failures.push(now());
      await sleep(50);
    }
  }
}

/** What survived on the promoted standby, measured against the targets. */
async function survival(d: Drill, promotedAt: number) {
  const promoted = postgres(`postgres://academy@127.0.0.1:${STANDBY.port}/academy`, { onnotice: () => {}, max: 1 });
  const ids = new Set((await promoted<{ id: string }[]>`select id from courses`).map((r) => r.id));
  const ready = await fetch(`${API}/readyz`).then((r) => r.json());
  await promoted.end();
  const lost = d.acked.filter((a) => !ids.has(a.id));
  const rtoMs = d.firstWriteAfterFailure - d.failedAt;
  const rpoMs = lost.length ? d.failedAt - Math.min(...lost.map((l) => l.at)) : 0;
  return {
    mode: SYNC ? "synchronous" : "asynchronous",
    detectionDelayMs: DETECT_MS,
    acknowledgedWrites: d.acked.length,
    lostWrites: lost.length,
    rpoMs,
    rtoMs,
    recoveryAfterPromotionMs: d.firstWriteAfterFailure - promotedAt,
    failedRequestsDuringOutage: d.failures.filter((t) => t >= d.failedAt).length,
    apiReadyAfter: ready,
    targets: { rpoMs: 5 * 60_000, rtoMs: 60 * 60_000 },
    passed: rpoMs <= 5 * 60_000 && rtoMs <= 60 * 60_000 && (!SYNC || lost.length === 0),
  };
}

async function main() {
  const { api, owner } = await prepare();

  // The writers share `d`: they see `stop` and the failure times as they are set below.
  const d: Drill = { acked: [], failures: [], stop: false, failedAt: 0, killedAt: 0, firstWriteAfterFailure: 0 };
  const writers = Array.from({ length: WRITERS }, (_, i) => writer(d, owner.token, i));

  await sleep(LOAD_BEFORE_MS);
  const lag = postgres(`postgres://academy@127.0.0.1:${PRIMARY.port}/academy`, { onnotice: () => {}, max: 1 });
  const [repl] =
    await lag`select state, sync_state, coalesce(extract(epoch from replay_lag) * 1000, 0)::float8 as replay_lag_ms from pg_stat_replication`;
  await lag.end();
  const ackedBefore = d.acked.length;
  log(
    `steady state: ${ackedBefore} writes acknowledged; replication ${repl?.state}/${repl?.sync_state}, replay lag ${Math.round(repl?.replay_lag_ms ?? 0)} ms`,
  );

  // ── The home region fails: kill the primary without a clean shutdown. ──
  d.failedAt = now();
  asPostgres("pg_ctl", ["-D", PRIMARY.dir, "-m", "immediate", "stop"]);
  d.killedAt = now();
  log("PRIMARY KILLED (immediate stop: no checkpoint, connections dropped)");

  await sleep(DETECT_MS);
  const promotedAt = now();
  asPostgres("pg_ctl", ["-D", STANDBY.dir, "-w", "promote"]);
  log(`standby promoted after ${DETECT_MS} ms detection delay`);

  if (!(await waitFor(async () => d.firstWriteAfterFailure > 0, 120_000)))
    throw new Error("writes did not recover within 2 minutes");
  log(`writes accepted again (${d.firstWriteAfterFailure - d.failedAt} ms after the failure)`);
  if (api.exitCode !== null) throw new Error(`the API process died (exit ${api.exitCode})`);
  await sleep(3000);
  d.stop = true;
  await Promise.all(writers);

  // ── What survived? ──
  const report = await survival(d, promotedAt);
  console.log(JSON.stringify(report, null, 2));
  writeFileSync(join(ROOT, `report-${report.mode}.json`), JSON.stringify(report, null, 2));

  api.kill("SIGTERM");
  await new Promise((r) => api.once("exit", r));
  try {
    asPostgres("pg_ctl", ["-D", STANDBY.dir, "-m", "fast", "stop"]);
  } catch {
    // already stopped
  }
  process.exit(report.passed ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  try {
    asPostgres("pg_ctl", ["-D", PRIMARY.dir, "-m", "immediate", "stop"]);
  } catch {
    /* stopped already, or never started: the drill fails anyway */
  }
  try {
    asPostgres("pg_ctl", ["-D", STANDBY.dir, "-m", "immediate", "stop"]);
  } catch {
    /* stopped already, or never started: the drill fails anyway */
  }
  process.exit(1);
});
