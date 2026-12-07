import { sweepLmsGuests } from "../compliance/lms-guest-erasure.js";
import { alertFailedReplays, replayDueErasures, replayErasures } from "../compliance/erase.js";
import { alertStuckErasedFiles, deleteErasedFiles } from "../compliance/erasure-files.js";
import { saveErasureLog } from "../compliance/erasure-log.js";
import type { JobContext, JobHandles } from "./context.js";

export async function startErasures({ services, log, config }: JobContext) {
  // Erasure reaches the end (ADR 0316). First the erasures a restored backup undid run again (those
  // the erasure log's file knows and the database doesn't); then, every ten minutes, files of erased
  // people the store refused are tried again (the platform's team hears of those that keep failing)
  // and the file follows the database.
  // An erased organisation the restore brought back is erased again too (ADR 0330), with what that needs.
  const erasureDeps = {
    sql: services.sql,
    redis: services.redis,
    collab: services.collab,
    identities: services.identities,
    store: services.store,
    keyring: services.keyring,
    mailer: services.mailer,
    config,
    directory: services.directory,
    erasureLogFile: config.erasureLogFile,
    log,
  };
  const erasureTickets = { sql: services.sql, mailer: services.mailer, config, log };
  await replayErasures(erasureDeps)
    .then((r) => alertFailedReplays(erasureTickets, r.failed, r.queued))
    .catch((err) => log.error({ err }, "running erasures again after a restore failed"));
  let erasureSweep: Promise<unknown> | undefined;
  const sweepErasures = () => {
    // Guests from an LMS whose time is up go first (ADR 0429); their files then with the rest.
    if (!erasureSweep)
      erasureSweep = sweepLmsGuests({ ...erasureDeps, mailer: services.mailer, config })
        .then((r) => {
          if (r.erased || r.failed) log.info(r, "guests from an LMS erased");
        })
        .catch((err) => log.error({ err }, "erasing guests from an LMS failed"))
        .then(() => deleteErasedFiles(services))
        .then(() => alertStuckErasedFiles(erasureTickets))
        // Replays that failed, once their pause is over or the console set them due again (ADR 0330).
        .then(() => replayDueErasures(erasureDeps))
        .then((r) => (r ? alertFailedReplays(erasureTickets, r.failed, r.queued) : undefined))
        .then(() => saveErasureLog(services.sql, config.erasureLogFile))
        .catch((err) => log.error({ err }, "erasure maintenance failed"))
        .finally(() => {
          erasureSweep = undefined;
        });
  };
  sweepErasures();
  const erasureTimer = setInterval(sweepErasures, 10 * 60_000);
  erasureTimer.unref();
  return { erasureDeps, erasureTimer, erasureSweep: () => erasureSweep };
}

/** What the erasures need, which the platform's retention takes too (./retention.ts). */
export type ErasureDeps = JobHandles<typeof startErasures>["erasureDeps"];
