import type { FastifyInstance, RouteOptions } from "fastify";
import { routeKey } from "./coverage.js";

/**
 * Routes that accept a session without an organisation (`authenticateAccount`, `authenticateCompanion`): what the token of
 * a platform account (free learners, the platform team) can reach, so its assistant lists those
 * tools only (ADR 0175). The routes still decide; this only keeps the list honest.
 */
export const accountRoutes = new Set<string>();

/** Installed before the routes are registered. */
export function recordAccountRoutes(app: FastifyInstance) {
  app.addHook("onRoute", (route: RouteOptions) => {
    const { authenticateAccount, authenticateCompanion } = app as unknown as {
      authenticateAccount?: unknown;
      authenticateCompanion?: unknown;
    };
    // The companion's routes take a platform account's own session too (ADR 0340).
    const hooks = [route.preHandler, route.onRequest].flat();
    if (![authenticateAccount, authenticateCompanion].some((h) => h && hooks.includes(h as never))) return;
    for (const method of [route.method].flat()) accountRoutes.add(routeKey(String(method), route.url));
  });
}
