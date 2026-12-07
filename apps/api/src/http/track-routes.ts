import type { FastifyInstance } from "fastify";
import { trackRegion } from "../ai/region.js";
import { trackThrough } from "../compliance/through.js";
import type { Sql } from "../db/client.js";
import type { Redis } from "ioredis";
import { trackZone } from "../time/detect-zone.js";

/**
 * Every route registered after this knows what its token acts through, for the activity logs
 * (ADR 0435), and the region of the person's organisation, for reading numbers (ADR 0514); and it notes the zone
 * the person's device reports (ADR 0535).
 */
export function trackRoutes(app: FastifyInstance, sql: Sql, redis: Redis): void {
  trackThrough(app);
  trackRegion(app, sql);
  trackZone(app, sql, redis);
}
