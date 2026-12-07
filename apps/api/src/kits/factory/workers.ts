/** How many factory jobs run at once (ADR 0397). */
import type { Sql } from "../../db/client.js";
import { FACTORY_SETTING_KEY } from "../consensus-setting.js";

export const DEFAULT_FACTORY_WORKERS = 2;
export const MAX_FACTORY_WORKERS = 4;

const WORKERS_CACHE_MS = 30_000;
let workersCached: { at: number; value: number } | null = null;

/** Drops the cached setting (tests). */
export const forgetFactoryWorkers = () => {
  workersCached = null;
};

/**
 * How many factory jobs run at once: the platform's setting (1 to 4, default 2), read live and kept
 * for half a minute, never above this node's ceiling (`COMMONS_WORKERS`).
 */
export async function factoryWorkers(sql: Sql, ceiling: number): Promise<number> {
  if (!workersCached || Date.now() - workersCached.at > WORKERS_CACHE_MS) {
    const [row] = await sql<
      { value: unknown }[]
    >`select value from platform_settings where key = ${FACTORY_SETTING_KEY}`;
    const n = (row?.value as { workers?: unknown } | undefined)?.workers;
    workersCached = {
      at: Date.now(),
      value:
        typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_FACTORY_WORKERS
          ? n
          : DEFAULT_FACTORY_WORKERS,
    };
  }
  return Math.min(workersCached.value, ceiling);
}
