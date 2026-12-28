/** Maintenance windows, the media cookie, health, the docs site's address, readiness and the reported client errors. */
import type { FastifyInstance } from "fastify";
import { installMediaSessions } from "../modules/media/session-routes.js";
import { installMaintenanceGuard } from "../ops/maintenance.js";
import { readinessOf, readinessRoute, runningRelease } from "../ops/release.js";
import { clientErrorRoutes } from "../logging/client-errors.js";
import type { OpsEvent } from "../http/log-redaction.js";
import type { AppContext } from "./context.js";

/** Maintenance, health, readiness, and the errors browsers and the learning app report (`onClientEvent`, ADR 0669). */
export async function registerOps(
  app: FastifyInstance,
  c: AppContext,
  onClientEvent?: (event: OpsEvent, count: number) => void,
) {
  const { config, services } = c;
  // Maintenance windows (ADR 0284): while locked every route answers 503, before any of them runs.
  app.decorate("maintenance", services.maintenance);
  installMaintenanceGuard(app, services.maintenance);
  // The media cookie (ADR 0337): before every route, which use app.signedInMedia.
  await installMediaSessions(app, { redis: services.redis, config });
  app.get("/healthz", async () => ({ status: "ok" }));
  // The pages' and the learning app's errors for the console's events store (central logging, ADR 0669).
  await clientErrorRoutes(app, { redis: services.redis, onEvent: onClientEvent });
  // Where the docs site with every public handbook is (ADR 0274), for the help's "All handbooks"; null without one. Signed in (ADR 0337).
  app.get("/v1/public/docs", { preHandler: [app.authenticateAccount] }, async () => ({ siteUrl: config.docs.siteUrl }));
  // Ready when the database and Redis answer; it also shows which release runs (ADR 0430) and its clocks (ADR 0535).
  readinessRoute(app, {
    check: async () => {
      await services.redis.ping();
      return readinessOf(services.sql);
    },
    cell: config.cell,
    release: runningRelease(app.log),
  });
}
