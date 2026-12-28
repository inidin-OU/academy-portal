/**
 * What the academy's server logs may hold, and the one format they share (the portal's ADR 0449 for the tables,
 * ADR 0667 for this file): no tokens, no row values, no email addresses, no query strings and no content. The
 * portal holds this file (apps/api/src/http/log-redaction.ts); the admin console keeps a byte-exact copy
 * (copies.json there), so both APIs write the same lines, redact the same way and group errors by the same
 * fingerprint. It imports nothing of either app.
 *
 * Many links carry a secret in the address (an invitation, a calendar feed, an unsubscribe link, signed media and
 * files, OAuth's code and state), and a database error's `detail` names the values of the row ("Key (email)=(…)").
 * So a request is logged by its route's template, never its real address, and an error without the fields that
 * hold values. Headers aren't logged at all.
 *
 * Every line is one JSON object with these fields (absent when unknown): `time` (ISO 8601, UTC), `level` (`trace` …
 * `fatal`), `component` (portal-api, portal-worker, portal-factory, console-api …), `host`, `requestId`, `job`
 * (`{ kind, id }`), `tenant` (an organisation's id, nothing else of it), `code`, `msg`, `stack` and `err` (the
 * error's kind and message).
 */
import { createHash, randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { FastifyInstance, FastifyRequest, FastifyServerOptions } from "fastify";

// ── Request ids ─────────────────────────────────────────────────────────────

/** The header a request's id travels in: nginx sets it, the APIs answer with it and pass it on to the lab nodes. */
export const REQUEST_ID_HEADER = "x-request-id";

/** A request id as nginx makes it ($request_id: 32 hex digits) or one of our services (a UUID): 8 to 64 safe characters. */
export const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$/;

/** The id a request came with when it is well-formed, else a new one (32 hex digits, like nginx's). */
export function requestIdOf(header: unknown): string {
  const value = Array.isArray(header) ? (header as unknown[])[0] : header;
  return typeof value === "string" && REQUEST_ID.test(value) ? value : randomUUID().replace(/-/g, "");
}

/** Fastify's `genReqId`: the request's own id from nginx, checked, or a new one. */
export const genReqId = (req: { headers: Record<string, unknown> }): string =>
  requestIdOf(req.headers[REQUEST_ID_HEADER]);

// ── Redaction ───────────────────────────────────────────────────────────────

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const AUTH_SCHEME = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const SECRET_PAIR =
  /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|authorization|cookie|session|signature)(\s*["']?\s*[:=]\s*["']?)[^\s"'&,;)}]+/gi;
/** A query string: from `?` up to the end of the address, when it has a `name=value`. */
const QUERY = /\?(?=[^\s"'#<>]*=)[^\s"'#<>]*/g;
/** A run of 40 and more letters and digits: a key, a token or a signature. */
const LONG_SECRET = /\b[A-Za-z0-9_-]{40,}\b/g;

/** A text with every secret, query string and email address in it replaced, cut to `max` characters. */
export function redactText(text: string, max = 1000): string {
  const out = text
    .replace(JWT, "[token]")
    .replace(AUTH_SCHEME, "$1 [redacted]")
    .replace(SECRET_PAIR, "$1$2[redacted]")
    .replace(QUERY, "?[query]")
    .replace(EMAIL, "[email]")
    .replace(LONG_SECRET, "[secret]");
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** Fields that hold what people wrote or read (course texts, chat, prompts): never logged. */
export const CONTENT_FIELDS = [
  "body",
  "content",
  "text",
  "html",
  "markdown",
  "prompt",
  "messages",
  "answer",
  "transcript",
] as const;

/** Fields that hold a secret: never logged, at the top and one level down. */
export const SECRET_FIELDS = [
  "password",
  "token",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
  "accessToken",
  "refreshToken",
] as const;

/** The paths pino censors in every line: headers, secrets and content, at the top and one level down. */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  ...[...SECRET_FIELDS, ...CONTENT_FIELDS].flatMap((f) => [f, `*.${f}`]),
];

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

/** A request in the log: method, the route's template (`/v1/media/:token/*`) and address; its id is the line's `requestId`. */
export function requestForLog(req: FastifyRequest): Record<string, unknown> {
  const route = req.routeOptions?.url;
  return { method: req.method, url: route ?? maskedPath(req.url ?? ""), remoteAddress: req.ip };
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

/** An error's code, when it has a short one (SQLSTATE, a Node or a provider code): else null. */
export function codeOf(err: unknown): string | null {
  const code = err instanceof Error ? (err as { code?: unknown }).code : undefined;
  if (typeof code === "number") return String(code);
  return typeof code === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(code) ? code : null;
}

// ── Fingerprints ────────────────────────────────────────────────────────────

/** A stack frame's place without its line and column, its folders up to the app's own, and a query. */
function normalFrame(line: string): string {
  return line
    .trim()
    .replace(/^at\s+/, "")
    .replace(/\?[^\s:)]*/g, "")
    .replace(/:\d+(:\d+)?(?=\)?$)/, "")
    .replace(/(?:file:\/\/)?[^\s(]*\/(src|dist|node_modules)\//, "$1/")
    .slice(0, 300);
}

/**
 * The top frame of a stack that is the code's own: the first one outside Node's internals and the packages, else the
 * first one; normalized, so a release that moved the line keeps the same fingerprint.
 */
export function frameOf(stack: string | null | undefined): string | null {
  const frames = (stack ?? "").split("\n").filter((l) => /^\s+at\s/.test(l));
  const own = frames.find((f) => !/node:internal|\(node:|node_modules\//.test(f)) ?? frames[0];
  return own ? normalFrame(own) : null;
}

/** A message as a template: numbers, ids, quoted values and what redaction left replaced, so repeats group. */
export function messageTemplate(msg: string): string {
  return redactText(msg, 300)
    .replace(/"[^"]*"|'[^']*'/g, "…")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ":id")
    .replace(/\d+/g, "#");
}

/** What makes two errors the same kind: their component, code (or error name), top frame and message template. */
export function fingerprintOf(parts: {
  component: string;
  code: string | null;
  frame: string | null;
  msg: string;
}): string {
  return createHash("sha256")
    .update([parts.component, parts.code ?? "", parts.frame ?? "", messageTemplate(parts.msg)].join("\u0000"))
    .digest("hex");
}

// ── Events ──────────────────────────────────────────────────────────────────

/** The levels an event can have: the shippers send warnings too, the APIs write errors and fatal ones. */
export type EventLevel = "warn" | "error" | "fatal";

/** A job a line belongs to: its kind (`factory.order`, `platform.erase_account` …) and id. */
export interface LogJob {
  kind: string;
  id: string;
}

/** One error or warning as the events store takes it (the console's `platform.ops_event_report`), already redacted. */
export interface OpsEvent {
  fingerprint: string;
  component: string;
  level: EventLevel;
  code: string | null;
  frame: string | null;
  msg: string;
  stack: string | null;
  host: string;
  requestId: string | null;
  job: LogJob | null;
  tenant: string | null;
  at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_KIND = /^[a-z][a-z0-9_.-]{0,39}$/;
const JOB_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const COMPONENT = /^[a-z][a-z0-9-]{1,39}$/;
const CODE = /^[A-Za-z0-9_.:-]{1,64}$/;
const HOST = /^[A-Za-z0-9.-]{1,253}$/;

/** A field's text when it has the expected form, else null. */
const matching = (value: unknown, form: RegExp): string | null =>
  typeof value === "string" && form.test(value) ? value : null;

/** A job as a line names it: `{ kind, id }`, or only an id (the factory's lines name `job: <id>`). */
export function jobOf(value: unknown, kind = "job"): LogJob | null {
  if (typeof value === "string" && JOB_ID.test(value)) return { kind, id: value };
  const j = value as Partial<LogJob> | null | undefined;
  return typeof j?.kind === "string" && JOB_KIND.test(j.kind) && typeof j.id === "string" && JOB_ID.test(j.id)
    ? { kind: j.kind, id: j.id }
    : null;
}

/** The raw parts of an event before it is checked and redacted. */
export interface EventParts {
  component: string;
  level: EventLevel;
  msg: string;
  err?: unknown;
  code?: unknown;
  stack?: unknown;
  host?: unknown;
  requestId?: unknown;
  job?: unknown;
  tenant?: unknown;
  at?: Date;
}

/** An event from its raw parts: every field checked or left out, the texts redacted, the fingerprint taken. */
export function eventOf(p: EventParts): OpsEvent {
  const err = p.err instanceof Error ? p.err : null;
  const code = matching(p.code, CODE) ?? codeOf(err);
  const rawStack = typeof p.stack === "string" ? p.stack : (err?.stack ?? null);
  const frame = frameOf(rawStack);
  const component = matching(p.component, COMPONENT) ?? "unknown";
  const msg = redactText(p.msg || err?.message || "", 1000);
  const key = code ?? (err && err.name !== "Error" ? err.name : null);
  return {
    fingerprint: fingerprintOf({ component, code: key, frame, msg }),
    component,
    level: p.level,
    code: key,
    frame,
    msg,
    stack: rawStack ? redactText(rawStack, 8000) : null,
    host: matching(p.host, HOST) ?? hostname(),
    requestId: matching(p.requestId, REQUEST_ID),
    job: jobOf(p.job),
    tenant: matching(p.tenant, UUID)?.toLowerCase() ?? null,
    at: (p.at ?? new Date()).toISOString(),
  };
}

// ── The logger ──────────────────────────────────────────────────────────────

/** How an API's logger writes: its component, what the moment adds (request, job, organisation) and where errors go. */
export interface LogFormat {
  component: string;
  /** The current request's or job's fields (`requestId`, `job`, `tenant`), from the app's own context. */
  context?: () => Readonly<Record<string, unknown>> | undefined;
  /** Every `error` and `fatal` line as an event: never awaited, never in the way of the line. */
  onEvent?: (event: OpsEvent) => void;
}

const boundOf = new WeakMap<object, Record<string, unknown>>();
/** A logger's bindings (child fields), read once per logger. */
function bindingsOf(logger: { bindings(): Record<string, unknown> }): Record<string, unknown> {
  let b = boundOf.get(logger);
  if (!b) boundOf.set(logger, (b = logger.bindings()));
  return b;
}

/** The fields the moment adds to a line that neither the line nor its logger has. */
function contextFields(format: LogFormat, bound: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = bound.component === undefined ? { component: format.component } : {};
  const ctx = format.context?.();
  if (ctx) for (const [k, v] of Object.entries(ctx)) if (v !== undefined && bound[k] === undefined) out[k] = v;
  return out;
}

/** The event of an `error` or `fatal` call: its object, message and error, with the logger's and the moment's fields. */
function eventOfCall(
  format: LogFormat,
  logger: { bindings(): Record<string, unknown> },
  args: unknown[],
  level: number,
): OpsEvent {
  const [first, second] = args;
  const obj = (first instanceof Error ? { err: first } : typeof first === "object" && first ? first : {}) as Record<
    string,
    unknown
  >;
  const err = obj.err ?? obj.error;
  const msg = typeof first === "string" ? first : typeof second === "string" ? second : "";
  const f = { ...contextFields(format, bindingsOf(logger)), ...bindingsOf(logger), ...obj };
  const job = jobOf(f.job, jobOf(format.context?.()?.job)?.kind ?? "job");
  return eventOf({
    component: String(f.component ?? format.component),
    level: level >= 60 ? "fatal" : "error",
    msg: msg || (err instanceof Error ? err.message : ""),
    err,
    code: f.code,
    requestId: f.requestId,
    job,
    tenant: f.tenant ?? f.tenantId,
  });
}

/** Lifts an error's stack and code to the line's own fields, redacted; its kind and message stay under `err`. */
function liftError(obj: Record<string, unknown>): Record<string, unknown> {
  const err = obj.err;
  if (!(err instanceof Error)) return obj;
  const { stack, ...rest } = errorForLog(err) as Record<string, unknown>;
  rest.message = redactText(String(rest.message ?? ""), 2000);
  return {
    ...obj,
    code: obj.code ?? codeOf(err) ?? undefined,
    err: rest,
    stack: typeof stack === "string" ? redactText(stack, 8000) : undefined,
  };
}

/** The options of an API's logger: the common format, the redaction and, with `onEvent`, its errors as events. */
export function loggerOptions(
  level: string,
  format: LogFormat = { component: "api" },
): NonNullable<Exclude<FastifyServerOptions["logger"], boolean>> {
  return {
    level,
    base: { host: hostname(), pid: process.pid },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    formatters: { level: (label: string) => ({ level: label }), log: liftError },
    mixin: (_obj: object, _level: number, logger: { bindings(): Record<string, unknown> }) =>
      contextFields(format, bindingsOf(logger)),
    hooks: {
      logMethod(
        this: { bindings(): Record<string, unknown> },
        args: unknown[],
        method: (...a: unknown[]) => void,
        n: number,
      ) {
        if (n >= 50 && format.onEvent) {
          try {
            format.onEvent(eventOfCall(format, this, args, n));
          } catch {
            // An event that couldn't be made never stops the line itself.
          }
        }
        method.apply(this, args);
      },
    },
    serializers: { req: requestForLog as never, err: errorForLog as never },
    // Should a header, a secret or a text ever be logged, these never are.
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  } as NonNullable<Exclude<FastifyServerOptions["logger"], boolean>>;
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
