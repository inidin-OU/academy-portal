/**
 * What a log line is about (ADR 0667): the request it belongs to, the job a worker runs and the organisation. A request
 * runs in its own context from its first hook on; a worker's job in one of its own, with the id of the request that
 * started it where that is known. The logger (http/log-redaction.ts) adds these fields to every line written inside,
 * also through `app.log` or a service's logger; the lab nodes get the request's id with each call.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance, RouteHandlerMethod } from "fastify";
import { REQUEST_ID_HEADER, type LogJob } from "../http/log-redaction.js";

/**
 * The fields of the moment: the request's id, the job and the organisation (its id only). A type, not an interface,
 * because the logger takes it as a record of fields (LogFormat.context).
 */
export type LogContext = {
  requestId?: string;
  job?: LogJob;
  tenant?: string;
};

const store = new AsyncLocalStorage<LogContext>();

/** The current request's or job's fields, for the logger's `context`; undefined outside of both. */
export const logContext = (): LogContext | undefined => store.getStore();

/** The id of the request this code runs for, also inside a job that request started; else undefined. */
export const currentRequestId = (): string | undefined => store.getStore()?.requestId;

/** Runs `fn` as a job (a worker's, the factory's, a platform job), with the request that started it if known. */
export function withLogContext<T>(ctx: LogContext, fn: () => T): T {
  return store.run({ ...ctx }, fn);
}

/** The request's id as a header for a call to one of our own services (a lab node); none outside a request. */
export function requestIdHeaders(): Record<string, string> {
  const id = currentRequestId();
  return id ? { [REQUEST_ID_HEADER]: id } : {};
}

/**
 * Gives every request its context and its id back in the answer: the hook runs the rest of the request inside the
 * context, and every route registered after this notes the organisation of the signed-in person once the
 * preHandlers checked the token. Registered first, before any other hook and route.
 */
export function installRequestContext(app: FastifyInstance): void {
  app.addHook("onRequest", (req, _reply, done) => {
    store.run({ requestId: req.id }, done);
  });
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header(REQUEST_ID_HEADER, req.id);
    return payload;
  });
  app.addHook("onRoute", (route) => {
    const handler = route.handler as RouteHandlerMethod;
    route.handler = function (this: FastifyInstance, req, reply) {
      const tid = (req as { user?: { tid?: unknown } }).user?.tid;
      const ctx = store.getStore();
      if (ctx && typeof tid === "string") ctx.tenant = tid;
      return handler.call(this, req, reply);
    } as RouteHandlerMethod;
  });
}
