import { sweepTrash } from "../trash/trash.js";
import { sweepSync } from "../companion/sync-relay.js";
import type { JobContext } from "./context.js";

/**
 * The trash, first after three minutes and then every six hours. The learning app's daily sync relay
 * sweep is started between the trash's sweep and its timers, as it always was.
 */
export function startTrashAndAppSync({ services, log }: JobContext) {
  // The trash (ADR 0325): what has been there 60 days (30 for a person's own) is deleted for good.
  let trashSweep: Promise<unknown> | undefined;
  const sweepTheTrash = () => {
    if (!trashSweep)
      trashSweep = sweepTrash({ sql: services.sql, store: services.store, log })
        .catch((err) => log.error({ err }, "trash sweep failed"))
        .finally(() => {
          trashSweep = undefined;
        });
  };
  // The learning app's sync relay (ADR 0389): envelopes past their week, vaults unused for a year.
  const sweepTheSync = () =>
    void sweepSync(services.sql, services.store).catch((err) => log.error({ err }, "sync relay sweep failed"));
  const appSyncTimer = setInterval(sweepTheSync, 24 * 3600_000);
  appSyncTimer.unref();
  const trashFirst = setTimeout(sweepTheTrash, 180_000);
  const trashTimer = setInterval(sweepTheTrash, 6 * 3600_000);
  trashFirst.unref();
  trashTimer.unref();
  return { appSyncTimer, trashFirst, trashTimer, trashSweep: () => trashSweep };
}
