import type { FastifyBaseLogger } from "fastify";
import type { Config } from "../config.js";
import type { Services } from "../services.js";

/**
 * What every job of `startWorkers` takes (apps/api/README.md, "Workers"). A job starts its timers and
 * consumers and returns what `stopWorkers` (./stop.ts) needs to end them; a job whose timers are never
 * cleared returns nothing.
 */
export interface JobContext {
  services: Services;
  log: FastifyBaseLogger;
  config: Config;
}

/** The value a job function returns, also for an async one. */
export type JobHandles<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
