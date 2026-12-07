import { processCreativeVariant } from "../modules/creative/variant-worker.js";
import { relayCreativeEvents, sweepCreativeAssets } from "../modules/creative/maintenance.js";
import type { JobContext } from "./context.js";

/** The creative space's events into the stream, every second; its timer is unref'd in startCreativeWork. */
export function startCreativeRelay({ services, log }: JobContext) {
  let creativeRelay: Promise<unknown> | undefined;
  let creativeRetryAt = 0;
  const relayCreative = () => {
    if (!creativeRelay && Date.now() >= creativeRetryAt)
      creativeRelay = relayCreativeEvents(services.sql, services.redis)
        .catch((err) => {
          creativeRetryAt = Date.now() + 5000;
          log.error({ err }, "creative event relay failed");
        })
        .finally(() => {
          creativeRelay = undefined;
        });
  };
  const creativeRelayTimer = setInterval(relayCreative, 1000);
  return { creativeRelayTimer, creativeRelay: () => creativeRelay };
}

/** Variant copies every second and the asset cleanup every minute (and once now). */
export function startCreativeWork({ services, log }: JobContext, creativeRelayTimer: NodeJS.Timeout) {
  creativeRelayTimer.unref();
  let creativeCopy: Promise<unknown> | undefined;
  const copyCreative = () => {
    if (!creativeCopy)
      creativeCopy = processCreativeVariant(services.sql, services.store, () =>
        log.warn("creative variant copy attempt failed; inspect creative_variant_jobs"),
      )
        .catch((err) => log.error({ err }, "creative variant worker failed"))
        .finally(() => {
          creativeCopy = undefined;
        });
  };
  const creativeCopyTimer = setInterval(copyCreative, 1000);
  creativeCopyTimer.unref();
  let creativeSweep: Promise<unknown> | undefined;
  const sweepCreative = () => {
    if (!creativeSweep)
      creativeSweep = sweepCreativeAssets(services.sql, services.store)
        .catch((err) => log.error({ err }, "creative asset cleanup failed"))
        .finally(() => {
          creativeSweep = undefined;
        });
  };
  sweepCreative();
  const creativeTimer = setInterval(sweepCreative, 60_000);
  creativeTimer.unref();
  return {
    creativeCopyTimer,
    creativeTimer,
    creativeCopy: () => creativeCopy,
    creativeSweep: () => creativeSweep,
  };
}
