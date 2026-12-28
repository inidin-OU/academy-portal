/**
 * The mail log's entries (ADR 0668, the console's ADR 0050 and migration 0055): one line per message the portal tries
 * to send, through `platform.mail_log_portal`. Never an address or content: the recipient's domain, the kind of mail,
 * the organisation's id, the way, the result, a short redacted error and a hash of the Message-ID. A failed or deferred
 * send also becomes an event of Logs → Errors and events (the console's function makes it). The console and the site
 * have their own copies of these few rules (no code is shared between the repositories).
 */
import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { domainToASCII } from "node:url";
import type { Sql } from "../db/client.js";
import { logContext } from "../logging/context.js";
import { QUIET_MS, Throttle } from "../logging/ignored.js";

/** What came of one message: sent, deferred (a passing failure) or failed (refused). */
export type MailResult = "sent" | "deferred" | "failed";

/** The way a message took, as the log names it: SMTP (also the local relay), Microsoft 365, or none set up. */
export type LoggedRoute = "smtp" | "m365" | "none";

/** One line of the mail log as the console's function takes it. */
export interface MailLogEntry {
  kind: string;
  domain: string | null;
  tenant: string | null;
  route: LoggedRoute;
  result: MailResult;
  code: string | null;
  error: string | null;
  messageHash: string | null;
  host: string;
  requestId: string | null;
}

/** The recipient's domain in lower case and as punycode, never the address; null when there is none. */
export function recipientDomain(to: string): string | null {
  const at = to.lastIndexOf("@");
  if (at < 0) return null;
  const domain = domainToASCII(
    to
      .slice(at + 1)
      .replace(/[>\s,;].*$/, "")
      .toLowerCase(),
  );
  return /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain) ? domain : null;
}

/** Node's and nodemailer's codes for a connection that didn't come about or broke off: worth trying again. */
const PASSING = new Set([
  "ECONNECTION",
  "ECONNREFUSED",
  "ECONNRESET",
  "EDNS",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ESOCKET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** A code the mail log takes, or null. */
const codeOf = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(value) ? value : null;

/**
 * Whether a failure is passing (deferred) or a refusal (failed), with its code: an SMTP answer's number (4xx passing,
 * 5xx refused), Microsoft 365's status (429 and 5xx passing), a connection's code (passing) or the error's own code.
 */
export function failureOf(err: unknown): { result: "deferred" | "failed"; code: string | null } {
  const e = (typeof err === "object" && err ? err : {}) as { responseCode?: unknown; code?: unknown; name?: unknown };
  if (typeof e.responseCode === "number")
    return { result: e.responseCode < 500 ? "deferred" : "failed", code: `smtp:${e.responseCode}` };
  const graph = err instanceof Error ? /^Microsoft 365 (sign-in|sendMail) failed \((\d{3})/.exec(err.message) : null;
  if (graph) {
    const status = Number(graph[2]);
    const passing = status === 429 || status >= 500;
    return { result: passing ? "deferred" : "failed", code: `m365:${status}` };
  }
  if (e.name === "TimeoutError" || e.name === "AbortError") return { result: "deferred", code: "timeout" };
  const code = codeOf(e.code);
  return { result: code && PASSING.has(code) ? "deferred" : "failed", code };
}

/** SHA-256 of a Message-ID, or null without one. */
export const messageHash = (messageId: unknown): string | null =>
  typeof messageId === "string" && messageId ? createHash("sha256").update(messageId).digest("hex") : null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The entry of one message, from what the sender knows of it. The organisation is the one the mail names (renderMail's
 * `tenantId`), else the organisation of the request or job that sends it (the log context).
 */
export function entryOf(
  mail: { to: string; kind?: string | undefined; tenantId?: string | undefined },
  route: LoggedRoute,
  outcome: { result: MailResult; code?: string | null; error?: string | null; messageId?: unknown },
): MailLogEntry {
  const ctx = logContext();
  const tenant = mail.tenantId ?? ctx?.tenant;
  return {
    kind: mail.kind && /^[a-z][a-z0-9_.-]{0,63}$/.test(mail.kind) ? mail.kind : "other",
    domain: recipientDomain(mail.to),
    tenant: tenant && UUID.test(tenant) ? tenant.toLowerCase() : null,
    route,
    result: outcome.result,
    code: outcome.code ?? null,
    error: outcome.error ? outcome.error.slice(0, 300) : null,
    messageHash: messageHash(outcome.messageId),
    host: hostname(),
    requestId: ctx?.requestId ?? null,
  };
}

/**
 * A warning about the mail's bookkeeping (the log, the console's mail_senders), once per ten minutes and topic: an
 * older console would say it with every mail. The throttle is the one of the ignored failures (logging/ignored.ts).
 */
export class MailTrouble {
  private readonly throttle = new Throttle(QUIET_MS);
  constructor(private readonly log?: { warn(obj: unknown, msg?: string): void }) {}

  /** Warns about `topic`, unless it did within the last ten minutes. */
  warn(topic: string, err: unknown, msg: string): void {
    const left = this.throttle.take(topic);
    if (left === null) return;
    this.log?.warn({ err, topic, ...(left ? { left } : {}) }, msg);
  }
}

/** Writes one entry; never throws and never holds up the send (the caller doesn't wait), a failure is a warning. */
export function writeMailLog(sql: Sql, entry: MailLogEntry, trouble: MailTrouble): void {
  void sql`select platform.mail_log_portal(${JSON.stringify(entry)}::text::jsonb)`.catch((err: unknown) =>
    trouble.warn("mail_log", err, "a mail log entry couldn't be written (is the console's migration 0055 there?)"),
  );
}
