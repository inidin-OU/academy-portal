import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance, RouteHandlerMethod } from "fastify";

/**
 * Through what a person acts (ADR 0435): a paired device (ADR 0363) or an
 * OAuth client (ADR 0348). Every route handler runs with what its token says, so each entry of the
 * activity logs written while it runs names them, without each writer passing them on. The portal's
 * own sessions carry neither.
 */
export interface Through {
  /** The paired device's id. */
  device?: string;
  /** The OAuth client the token was given to. */
  client?: string;
}

const store = new AsyncLocalStorage<Through>();

/** What the request being handled acts through; nothing outside a request or for the portal's own sessions. */
export const actingThrough = (): Through | undefined => store.getStore();

/** The details an activity-log entry gets: the writer's own, plus the device and client (never overwritten). */
export function withThrough(details: Record<string, unknown> | undefined): Record<string, unknown> {
  const t = store.getStore();
  if (!t || (!t.device && !t.client)) return details ?? {};
  return { ...(t.device ? { device: t.device } : {}), ...(t.client ? { client: t.client } : {}), ...details };
}

/**
 * Wraps every route registered after this: its handler runs with the device and client of the
 * request's token. After the preHandlers, so the token was checked and `req.user` is set.
 */
export function trackThrough(app: FastifyInstance): void {
  app.addHook("onRoute", (route) => {
    const handler = route.handler as RouteHandlerMethod;
    route.handler = function (this: FastifyInstance, req, reply) {
      const user = (req as { user?: { dev?: string; oc?: string } }).user;
      const through: Through = { ...(user?.dev ? { device: user.dev } : {}), ...(user?.oc ? { client: user.oc } : {}) };
      return store.run(through, () => handler.call(this, req, reply));
    } as RouteHandlerMethod;
  });
}

/** Runs `fn` as acting through these (tests, and work a request hands on in-process). */
export const runThrough = <T>(through: Through, fn: () => T): T => store.run(through, fn);
