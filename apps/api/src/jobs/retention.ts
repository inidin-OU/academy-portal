import { sweepRetention } from "../retention/engine.js";
import { runPlatformRetention } from "../retention/platform.js";
import { rekeyPrivatePhotos } from "../compliance/consents.js";
import type { JobContext } from "./context.js";
import type { Sql } from "../db/client.js";
import { operationDay } from "../time/operation.js";
import type { ErasureDeps } from "./erasure.js";

/**
 * Drops the shipping addresses past their retention date. The sweep is the platform's own run: their last day
 * ends at midnight in the platform zone (ADR 0535, stage 1). Returns how many went.
 */
export async function sweepMaterialAddresses(sql: Sql): Promise<number> {
  const [t] = await sql<{ there: boolean }[]>`select to_regclass('public.material_addresses') is not null as there`;
  if (!t?.there) return 0;
  return (await sql`delete from material_addresses where delete_after < ${operationDay()}::date`).count;
}

/** Shipping addresses of the former material module, every six hours. */
export function startAddressSweep({ services, log }: JobContext) {
  // Shipping addresses of the former material module end with their retention date (ADR 0081); its
  // tables only remain where they held data when migration 0173 ran (ADR 0086).
  const dropAddresses = () =>
    void sweepMaterialAddresses(services.sql).catch((err) => log.error({ err }, "material address sweep failed"));
  const addressTimer = setInterval(dropAddresses, 6 * 60 * 60 * 1000);
  addressTimer.unref();
  return addressTimer;
}

/**
 * The organisations' and then the platform's retention, first after two minutes and then hourly; the
 * private photos' new addresses, first after 90 seconds and then hourly.
 */
export function startRetention({ services, log, config }: JobContext, erasureDeps: ErasureDeps) {
  // The platform's own data after the organisations' (ADR 0324): once a day, its periods from the plan.
  const platformRetention = { ...erasureDeps, mailer: services.mailer, config, log };
  let retentionSweep: Promise<void> | undefined;
  const retain = () => {
    if (!retentionSweep)
      retentionSweep = sweepRetention(services.sql, services.store, log)
        .catch((err) => log.error({ err }, "retention failed"))
        .then(() => runPlatformRetention(platformRetention))
        .then(
          () => undefined,
          (err: unknown) => log.error({ err }, "the platform's retention failed"),
        )
        .finally(() => {
          retentionSweep = undefined;
        });
  };
  // Photos made private by migration 0354 (consent without its words) move to new private addresses (ADR 0297).
  const rekey = () =>
    void rekeyPrivatePhotos({ sql: services.sql, store: services.store }).catch((err) =>
      log.error({ err }, "moving private photos failed"),
    );
  const rekeyFirst = setTimeout(rekey, 90_000);
  const rekeyTimer = setInterval(rekey, 3600_000);
  rekeyFirst.unref();
  rekeyTimer.unref();
  const retentionFirst = setTimeout(retain, 120_000);
  const retentionTimer = setInterval(retain, 3600_000);
  retentionFirst.unref();
  retentionTimer.unref();
  return { retentionFirst, retentionTimer, rekeyFirst, rekeyTimer, retentionSweep: () => retentionSweep };
}
