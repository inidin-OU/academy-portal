import { createHmac, timingSafeEqual } from "crypto";

/** The academy's public events (docs/webhooks.md); a test in this package keeps the list in step. */
export const EVENTS = [
  "person.created",
  "person.updated",
  "person.deactivated",
  "person.reactivated",
  "person.erased",
  "person.restricted",
  "person.restriction_lifted",
  "enrollment.created",
  "enrollment.revoked",
  "course.published",
  "course.completed",
  "course.completion_revoked",
  "training.assigned",
  "training.due_soon",
  "training.overdue",
  "training.completed",
  "training.expiring",
  "training.dropped",
  "training.completion_revoked",
  "certificate.issued",
  "certificate.expiring",
  "certificate.revoked",
  "requirement.created",
  "team.training_overview",
  "live_session.scheduled",
  "live_session.changed",
  "live_session.cancelled",
  "course_run.started",
  "course_run.awaiting_approval",
  "course_run.completed",
  "course_run.failed",
  "course_run.cancelled",
  "invitation.accepted",
  "class.member_added",
  "program.assigned",
] as const;

/** "course.completion_revoked" → "Course Completion Revoked". */
export const eventName = (event: string) =>
  event
    .split(/[._]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

const TOLERANCE_SECONDS = 5 * 60;
type Headers = Record<string, string | string[] | undefined>;
const header = (h: Headers, name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * Standard Webhooks, as the academy signs: HMAC-SHA256 over `id.timestamp.body` with the
 * base64 key after `whsec_`, sent as `v1,<base64>` (several may be listed while a key rotates).
 */
export function verifySignature(secret: string, headers: Headers, rawBody: Buffer | string, now = Date.now()): boolean {
  const id = header(headers, "webhook-id"),
    timestamp = header(headers, "webhook-timestamp"),
    signatures = header(headers, "webhook-signature");
  if (!id || !timestamp || !signatures || !secret.startsWith("whsec_") || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const body = typeof rawBody === "string" ? Buffer.from(rawBody) : rawBody;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.`).update(body).digest();
  return signatures.split(" ").some((s) => {
    const [version, value] = s.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface Page {
  items: Record<string, unknown>[];
  next: string | null;
}

/** Reads the academy's cursor pages (at most 100 at a time) until `limit` items, or all of them. */
export async function collect(
  fetchPage: (query: { limit: number; after?: string }) => Promise<Page>,
  returnAll: boolean,
  limit: number,
) {
  const items: Record<string, unknown>[] = [];
  let after: string | undefined;
  for (;;) {
    const wanted = returnAll ? 100 : Math.min(100, limit - items.length);
    if (wanted <= 0) break;
    const page = await fetchPage({ limit: wanted, ...(after ? { after } : {}) });
    items.push(...page.items);
    if (!page.next) break;
    after = page.next;
  }
  return returnAll ? items : items.slice(0, limit);
}

/** A date for the academy's day fields (entry date): YYYY-MM-DD, as n8n's date pickers give a full timestamp. */
export const day = (value: string) => /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? value;

/** HTTP Basic for OAuth client credentials (RFC 6749 §2.3.1: form-encoded id and secret). */
export const basic = (id: string, secret: string) =>
  "Basic " + Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64");
