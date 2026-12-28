// First: the platform zone becomes Node's before any other module reads a time (ADR 0535).
import "./time/set-process-zone.js";
// Then TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "./commons/pq-tls-boot.js";
import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";
import { createServices, startWorkers, type Workers } from "./services.js";
import { isLocked } from "./ops/maintenance.js";
import { beginLock } from "./ops/maintenance-lock.js";
import { migrate } from "./db/migrate.js";
import { previewConfigOf, previewServer } from "./labs/preview.js";
import { SHUTDOWN_BOUND_MS, SHUTDOWN_GRACE_MS } from "./ops/shutdown.js";
import { checkClock } from "./time/start-check.js";
import { platformTableWarnings } from "./db/platform-tables.js";
import { platformTimeZone } from "./time/platform-zone.js";
import { EventRecorder } from "./logging/events.js";
import { setIgnoredLog, warnIgnored } from "./logging/ignored.js";
import { join } from "node:path";

const config = loadConfig();
const services = createServices(config);
// The database session and Node count in the platform zone, both set by the API itself; anything else is
// set over from outside, and the API doesn't start on it (ADR 0535).
const clock = await checkClock(services.sql, platformTimeZone()).catch((err: unknown) => {
  console.error(`!! the API does not start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
// The API's, the workers' and the factory's errors as events for the console's store (ADR 0667); a fatal one is noted
// in the storage folder at once and written after the restart.
const events = new EventRecorder(join(config.storageDir, ".ops-events"));
const app = await buildApp(config, services, { onEvent: events.record, onClientEvent: events.recordClient });
// The failures the code ignores on purpose say so in the API's log, once per ten minutes and kind (logging/ignored.ts).
setIgnoredLog(app.log);
events.attach(services.sql, (obj, msg) => app.log.warn(obj, msg));
/** The workers' lines name their component (ADR 0667); the course factory's its own (jobs/kits.ts). */
const workerLog = app.log.child({ component: "portal-worker" });
app.log.info({ timeZone: clock }, "the platform's clock");
// An error nobody caught still ends the process, as Node does by default, and the service manager
// starts it again; the monitor only writes it to the log first, with where it came from (ADR 0526).
process.on("uncaughtExceptionMonitor", (err, origin) =>
  app.log.fatal({ err, origin }, "uncaught error: the process ends and its service starts it again"),
);
if (config.ai.ignoredPlatformSettings) {
  app.log.warn(
    "AI_PROVIDER, AI_MODEL and the AI providers' API keys are ignored in production: each organisation connects its own language model under Admin → Integrations, and platform administrators set the AI learning companion's under Platform (ADR 0018)",
  );
}

if (config.env !== "production") {
  // Production runs migrations as a separate deploy step (`pnpm db:migrate`).
  const applied = await migrate(services.sql, undefined, (m) => app.log.info(m));
  if (applied.length) app.log.info({ applied }, "migrations applied");
}
// Signatures made with the root still count for a while after the switch to one key per purpose (ADR 0619).
await config.keys
  .loadOverlap(services.sql)
  .catch((err: unknown) =>
    app.log.warn({ err }, "the purpose keys' overlap couldn't be read: only the new keys count"),
  );
// The operator's tables in `public` and in `platform` at once (ADR 0449): the search path would take the copy in
// `public`. Loud, but no stop: /readyz keeps the warning for the console's server status.
for (const warning of await platformTableWarnings(services.sql).catch(
  warnIgnored("db.platform-tables", "the check for the operator's tables in both schemas couldn't run", []),
))
  app.log.error({ warning }, "!! the operator's tables are in both schemas public and platform; see ADR 0449");

// The background work rests while a maintenance window is locked (ADR 0284): nothing writes then,
// so the backup taken at the lock's start is the whole state. It starts again once the lock ends.
let workers: Workers | null = isLocked(await services.maintenance.state())
  ? null
  : await startWorkers(services, workerLog, config);
if (!workers) app.log.warn("maintenance lock: background work rests until the window ends");
let switching = Promise.resolve();
const followLock = () => {
  switching = switching
    .then(async () => {
      const locked = isLocked(await services.maintenance.state());
      if (locked && workers) {
        app.log.warn("maintenance lock began: saving lab sessions, closing live rooms, stopping the background work");
        await beginLock(services, config, app.log).catch((err: unknown) =>
          app.log.error({ err }, "the maintenance lock's first steps failed"),
        );
        const stopping = workers;
        workers = null;
        await stopping.stop();
        app.log.warn("background work stopped");
      } else if (!locked && !workers && !shuttingDown) {
        app.log.info("maintenance lock ended: starting the background work");
        workers = await startWorkers(services, workerLog, config);
      }
    })
    .catch((err: unknown) => app.log.error({ err }, "following the maintenance state failed"));
};
const lockTimer = services.maintenance.enabled ? setInterval(followLock, 5000) : undefined;
lockTimer?.unref();
await app.listen({ host: config.host, port: config.port });
// The preview of lab sessions on a port of its own: the web server sends *.<preview domain> there (ADR 0186).
const previewConfig = previewConfigOf(config);
const preview = previewConfig
  ? previewServer({ sql: services.sql, sessions: services.labSessions, config: previewConfig, log: app.log })
  : null;
preview?.listen(previewConfig!.port, config.host, () =>
  app.log.info({ port: previewConfig!.port, domain: previewConfig!.domain }, "lab preview listening"),
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal, graceMs: SHUTDOWN_GRACE_MS, boundMs: SHUTDOWN_BOUND_MS }, "shutting down");
  // Bounded (src/ops/shutdown.ts): requests still open after the grace are cut, and after the bound the process ends.
  setTimeout(() => {
    app.log.warn("requests still open after the grace: closing their connections");
    app.server.closeAllConnections();
    preview?.closeAllConnections();
  }, SHUTDOWN_GRACE_MS).unref();
  setTimeout(() => {
    app.log.error("shutdown took longer than its bound: exiting");
    process.exit(1);
  }, SHUTDOWN_BOUND_MS).unref();
  clearInterval(lockTimer);
  let clean = true;
  const step = async (name: string, run: () => unknown) => {
    try {
      await run();
    } catch (err) {
      clean = false;
      app.log.error({ err, step: name }, "a shutdown step failed");
    }
  };
  await step("http", () => app.close());
  await step("preview", () => preview?.close());
  await step("maintenance", () => switching);
  await step("workers", () => workers?.stop());
  await step("events", () => events.stop());
  await step("services", () => services.close());
  app.log.info("stopped");
  process.exit(clean ? 0 : 1);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
