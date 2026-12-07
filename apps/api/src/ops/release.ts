import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { Sql } from "../db/client.js";
import { readClock, type Clock } from "../time/start-check.js";
import { platformTableWarnings } from "../db/platform-tables.js";
import { platformTimeZone } from "../time/platform-zone.js";

// Which release runs (ADR 0430, 0444): update.sh builds the release into
// /opt/academy/portal/releases/<commit>, and its .release/manifest.json says what it is. /readyz shows
// three of its fields, so an administrator and the release's own check see the running build. A checkout
// or a development run has no manifest: the answer then says null.

/** What /readyz tells about the running release. Nothing about paths or the environment. */
export interface RunningRelease {
  commit: string;
  builtAt: string;
  ciRun: string | null;
}

/** The release's root: the folder two up from apps/api, found from this code (src/ops or the bundled dist). */
export function releaseRoot(from = dirname(fileURLToPath(import.meta.url))): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, "utf8")) as { name?: unknown }).name === "@academy/api")
          return dirname(dirname(dir));
      } catch {
        // Not the API's: keep looking.
      }
    }
    if (dirname(dir) === dir) return null;
  }
}

const COMMIT = /^[0-9a-f]{7,64}$/;
const shortText = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 64 && /^[\w.:+-]+$/.test(v);

/**
 * Reads the manifest's commit, build time and CI run. Missing: null, with one info line. Broken or
 * unexpected: null, with one warning. It never throws, so start-up never fails because of it.
 */
export function readRelease(
  file: string | null,
  log?: Pick<FastifyBaseLogger, "info" | "warn">,
): RunningRelease | null {
  if (!file || !existsSync(file)) {
    log?.info("no release manifest: running from a checkout");
    return null;
  }
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as {
      commit?: unknown;
      builtAt?: unknown;
      ci?: { run?: unknown } | null;
    };
    const run = m.ci?.run;
    const ciRun = typeof run === "number" && Number.isSafeInteger(run) ? String(run) : (run ?? null);
    if (
      typeof m.commit !== "string" ||
      !COMMIT.test(m.commit) ||
      !shortText(m.builtAt) ||
      (ciRun !== null && !shortText(ciRun))
    ) {
      throw new Error("unexpected fields");
    }
    return { commit: m.commit, builtAt: m.builtAt, ciRun };
  } catch (err) {
    log?.warn(
      { reason: err instanceof Error ? err.message : String(err) },
      "the release manifest could not be read: /readyz shows release null",
    );
    return null;
  }
}

let atStart: { release: RunningRelease | null } | undefined;
/** The running release, read once per process. */
export function runningRelease(log?: Pick<FastifyBaseLogger, "info" | "warn">): RunningRelease | null {
  if (!atStart) {
    const root = releaseRoot();
    atStart = { release: readRelease(root ? join(root, ".release", "manifest.json") : null, log) };
  }
  return atStart.release;
}

/**
 * GET /readyz: ready when the database and Redis answer, with the cell, the running release and the clocks
 * it runs on (the platform zone, the database session's and Node's, ADR 0535), for the console's server status.
 */
export function readinessRoute(
  app: FastifyInstance,
  opts: {
    /**
     * Throws when the database or Redis doesn't answer; may name the clocks the API runs on and what to warn about
     * (readinessOf).
     */
    check(): Promise<Readiness | unknown>;
    cell: { id: string; region: string };
    release: RunningRelease | null;
  },
) {
  app.get("/readyz", async (_req, reply) => {
    try {
      const checked = (await opts.check()) as Readiness | undefined;
      const warnings = checked?.warnings ?? [];
      return {
        status: "ready",
        cell: opts.cell.id,
        region: opts.cell.region,
        release: opts.release,
        timeZone: checked?.clock,
        // Ready all the same: a warning is for the operator (the console's server status), not a reason to stop.
        ...(warnings.length ? { warnings } : {}),
      };
    } catch {
      return reply.status(503).send({ status: "unavailable" });
    }
  });
}

/** What /readyz shows beyond "ready": the clocks (ADR 0535) and warnings for the operator. */
export interface Readiness {
  clock?: Clock;
  warnings?: string[];
}

/**
 * The clocks for /readyz, read from the database (which so answers too) and Node (ADR 0535), and a warning when
 * the operator's tables are in both schemas (ADR 0449).
 */
export const readinessOf = async (sql: Sql): Promise<Readiness> => ({
  clock: await readClock(sql, platformTimeZone()),
  warnings: await platformTableWarnings(sql),
});
