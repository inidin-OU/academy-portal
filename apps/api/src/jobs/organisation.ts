import { sendContractNotices, sweepExports } from "../modules/organisation/contract-duties.js";
import { scheduleErasures } from "../modules/organisation/erasure.js";
import type { JobContext } from "./context.js";

/** New versions of the organisations' contracts announced, hourly. */
export function startContractNotices({ services, log, config }: JobContext) {
  // The organisations' contracts in operation (ADR 0267): new versions announced hourly, exports built as asked.
  let noticeSweep: Promise<unknown> | undefined;
  const noticeTimer = setInterval(() => {
    if (!noticeSweep)
      noticeSweep = sendContractNotices({ sql: services.sql, mailer: services.mailer, config }, log)
        .catch((err) => log.error({ err }, "contract notice sweep failed"))
        .finally(() => {
          noticeSweep = undefined;
        });
  }, 60 * 60_000);
  noticeTimer.unref();
}

/** Organisations that left: their erasure scheduled and announced, hourly. */
export function startOrganisationErasures({ services, log, config }: JobContext) {
  // Organisations that left: their erasure scheduled and announced, hourly (ADR 0315).
  let orgErasureSweep: Promise<unknown> | undefined;
  const orgErasureTimer = setInterval(() => {
    if (!orgErasureSweep)
      orgErasureSweep = scheduleErasures({ sql: services.sql, mailer: services.mailer, config }, log)
        .catch((err) => log.error({ err }, "organisation erasure sweep failed"))
        .finally(() => {
          orgErasureSweep = undefined;
        });
  }, 60 * 60_000);
  orgErasureTimer.unref();
}

/** The organisations' exports, built as asked, every 30 seconds. */
export function startOrganisationExports({ services, log, config }: JobContext) {
  let exportSweep: Promise<unknown> | undefined;
  const exportTimer = setInterval(() => {
    if (!exportSweep)
      exportSweep = sweepExports(
        { sql: services.sql, mailer: services.mailer, config, store: services.store, keyring: services.keyring },
        log,
      )
        .catch((err) => log.error({ err }, "organisation export sweep failed"))
        .finally(() => {
          exportSweep = undefined;
        });
  }, 30_000);
  exportTimer.unref();
}
