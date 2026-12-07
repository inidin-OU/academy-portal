import type { FastifyInstance, FastifyRequest, FastifyServerOptions } from "fastify";

/*
 * What the API's log may hold: no tokens and no row
 * values. Many links carry a secret in the address (an invitation, a calendar feed, an unsubscribe
 * link, signed media and files, OAuth's code and state), and a database error's `detail` names the
 * values of the row ("Key (email)=(…)"). So a request is logged by its route's template, never its
 * real address, and an error without the fields that hold values. Headers aren't logged at all.
 */

/** A path segment that looks like a secret or an id: long, or hex/base64url of 16 characters and more. */
const SECRET_SEGMENT = /^(?=.{16,})[A-Za-z0-9_\-.~%=+]+$/;

/** The address without its query, every segment that may be a secret replaced (for routes that matched none). */
export function maskedPath(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? "";
  return path
    .split("/")
    .map((s) => (SECRET_SEGMENT.test(s) ? ":masked" : s))
    .join("/");
}

/** A request in the log: method, the route's template (`/v1/media/:token/*`), id and address. */
export function requestForLog(req: FastifyRequest): Record<string, unknown> {
  const route = req.routeOptions?.url;
  return { method: req.method, url: route ?? maskedPath(req.url ?? ""), reqId: req.id, remoteAddress: req.ip };
}

/** Fields of errors that carry the values of a row or a query (postgres.js, pg). */
const VALUE_FIELDS = new Set(["detail", "parameters", "args", "query", "where", "internalQuery", "hint"]);

/** An error in the log: its kind, message, code and stack, and what it wraps, without row values. */
export function errorForLog(err: unknown, depth = 0): unknown {
  if (!(err instanceof Error) || depth > 3) return err;
  const out: Record<string, unknown> = { type: err.name, message: err.message, stack: err.stack };
  for (const [k, v] of Object.entries(err)) {
    if (VALUE_FIELDS.has(k) || k in out) continue;
    out[k] = typeof v === "object" && v !== null ? (v instanceof Error ? errorForLog(v, depth + 1) : "[object]") : v;
  }
  if (err.cause !== undefined) out.cause = errorForLog(err.cause, depth + 1);
  return out;
}

/** The options of the API's logger. */
export function loggerOptions(level: string): NonNullable<Exclude<FastifyServerOptions["logger"], boolean>> {
  return {
    level,
    serializers: { req: requestForLog as never, err: errorForLog as never },
    // Should a header or a body ever be logged, these never are.
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "headers.authorization",
        "headers.cookie",
        "body.password",
        "body.token",
      ],
      censor: "[redacted]",
    },
  };
}

/**
 * Fastify's own answer to an address no route matches, without its log line: that line names the
 * whole address, query and all. The answer keeps its shape; its message names the masked path.
 */
export function quietNotFound(app: FastifyInstance): void {
  app.setNotFoundHandler((req, reply) => {
    void reply
      .status(404)
      .send({ message: `Route ${req.method}:${maskedPath(req.url)} not found`, error: "Not Found", statusCode: 404 });
  });
}
