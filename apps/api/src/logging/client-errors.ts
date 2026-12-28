/**
 * Errors of the portal's pages and of the learning app as events (central logging, ADR 0669). The browsers post
 * their uncaught errors to `POST /v1/client-errors` (web/src/lib/client-errors.ts), signed in or not: the sign-in page
 * can fail too. The learning app posts its crash and error reports to `POST /v1/app/errors` with its own token. Both
 * go through the API's event recorder (logging/events.ts) into the console's store, as components `portal-web` and
 * `companion`, redacted again here (http/log-redaction.ts) and with the organisation's id when there is one, never
 * the person's. Tight limits per address, per session or device and for everyone together keep a flood out.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Claims } from "../auth/plugin.js";
import { limit } from "../auth/ratelimit.js";
import { parseBody } from "../errors.js";
import { eventOf, REQUEST_ID, type OpsEvent } from "../http/log-redaction.js";

/** What the routes need: Redis for the limits and where events go (the recorder's `recordClient`; none in most tests). */
export interface ClientErrorDeps {
  redis: Redis;
  onEvent?: (event: OpsEvent, count: number) => void;
}

/** A browser's error as web/src/lib/client-errors.ts sends it: masked there, redacted again here. */
export const ClientErrorBody = z.object({
  message: z.string().min(1).max(1000),
  stack: z.string().max(8000).optional(),
  /** The page as its route pattern, without ids. */
  page: z
    .string()
    .max(200)
    .regex(/^\/[A-Za-z0-9/_\-[\]]*$/),
  /** The browser's family, major version and system, e.g. "Firefox 133 (Windows)". */
  agent: z
    .string()
    .regex(/^[A-Za-z0-9 ().-]{1,60}$/)
    .optional(),
  requestId: z.string().regex(REQUEST_ID).optional(),
});

/** One report of the learning app: masked on the device, redacted again here. */
const AppReport = z.object({
  type: z.string().regex(/^[A-Za-z0-9_$.<>, -]{1,80}$/),
  message: z.string().min(1).max(500),
  stack: z.string().max(4000).optional(),
  fatal: z.boolean().optional(),
  count: z.number().int().min(1).max(1000).optional(),
  at: z.iso.datetime().optional(),
});

/** The learning app's reports: its version and platform, then 1 to 20 reports. */
export const AppErrorBody = z.object({
  app: z.object({
    version: z.string().regex(/^[0-9A-Za-z.+-]{1,40}$/),
    platform: z.string().regex(/^[a-z]{2,16}$/),
  }),
  reports: z.array(AppReport).min(1).max(20),
});

/** Limits: per address and minute, per session or device and minute, and for everyone together per minute. */
const PER_ADDRESS = 20;
const PER_SESSION = 20;
const PER_DEVICE = 10;
const ALL_ANONYMOUS = 300;
const ALL_APPS = 600;

/** The organisation of the signed-in session a browser sent along, or null: a report never needs a session. */
async function sessionOf(app: FastifyInstance, req: FastifyRequest): Promise<Claims | null> {
  const sent = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!sent) return null;
  try {
    const token = await app.sessionToken(req, sent);
    return token ? app.jwt.verify<Claims>(token) : null;
  } catch {
    return null;
  }
}

/**
 * A Dart stack's frames (`#0      main (package:app/main.dart:10:5)`) as `at` lines, so the top frame of the app's
 * own code makes the fingerprint as a JavaScript stack's does.
 */
export function dartFrames(stack: string): string {
  return stack.replace(/^#\d+\s+(.+?) \((.+)\)\s*$/gm, "    at $1 ($2)");
}

/** A browser's error as an event of `portal-web`: the page and message make its kind, its stack names the browser. */
export function webEvent(body: z.output<typeof ClientErrorBody>, tenant: string | null): OpsEvent {
  const head = body.agent ? `browser: ${body.agent}\n` : "";
  return eventOf({
    component: "portal-web",
    level: "error",
    msg: `${body.page}: ${body.message}`,
    stack: body.stack ? `${head}${body.stack}` : head || undefined,
    requestId: body.requestId,
    tenant,
  });
}

/** A learning app's report as an event of `companion`: its type is the code, its stack names version and platform. */
export function appEvent(
  app: z.output<typeof AppErrorBody>["app"],
  r: z.output<typeof AppReport>,
  tenant: string | null,
): OpsEvent {
  const code = /^[A-Za-z0-9_.:-]{1,64}$/.test(r.type) ? r.type : r.type.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 64);
  return eventOf({
    component: "companion",
    level: r.fatal ? "fatal" : "error",
    msg: r.message,
    code,
    stack: `app: ${app.version} (${app.platform})\n${dartFrames(r.stack ?? "")}`.trimEnd(),
    tenant,
    at: r.at ? new Date(r.at) : undefined,
  });
}

/** The two routes: the portal's pages' errors and the learning app's. */
export async function clientErrorRoutes(app: FastifyInstance, deps: ClientErrorDeps): Promise<void> {
  const record = deps.onEvent ?? (() => undefined);

  app.post("/v1/client-errors", { bodyLimit: 16 * 1024 }, async (req, reply) => {
    const body = parseBody(ClientErrorBody, req.body);
    const claims = await sessionOf(app, req);
    await limit(deps.redis, `client-errors:ip:${req.ip}`, PER_ADDRESS, 60);
    if (claims) await limit(deps.redis, `client-errors:session:${claims.sid ?? claims.sub}`, PER_SESSION, 60);
    else await limit(deps.redis, "client-errors:anonymous", ALL_ANONYMOUS, 60);
    record(webEvent(body, claims?.tid || null), 1);
    return reply.status(204).send();
  });

  app.post("/v1/app/errors", { bodyLimit: 64 * 1024, preHandler: [app.authenticateAccount] }, async (req, reply) => {
    // Only the learning app's own token: a browser's errors go to /v1/client-errors.
    if (!req.user.app)
      return reply.status(403).send({ error: "app_only", message: "only the learning app reports here" });
    const body = parseBody(AppErrorBody, req.body);
    await limit(deps.redis, `app-errors:ip:${req.ip}`, PER_ADDRESS, 60);
    await limit(deps.redis, `app-errors:device:${req.user.dev ?? req.user.sub}`, PER_DEVICE, 60);
    await limit(deps.redis, "app-errors:all", ALL_APPS, 60);
    const tenant = req.user.kind === "account" ? null : req.user.tid || null;
    // A report the device counted several times stands for all of them.
    for (const r of body.reports) record(appEvent(body.app, r, tenant), r.count ?? 1);
    return reply.status(204).send();
  });
}
