/**
 * Appointments straight into people's Outlook calendars (ADR 0091), with the Entra app of the
 * organisation's Microsoft sign-in and the Graph application permission Calendars.ReadWrite. The
 * academy keeps the Outlook id of each entry it made (`outlook_events`), so a change updates it and
 * a cancellation deletes it. Where Outlook can't be reached, the caller mails the invitation.
 */

import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import { clientCredentialsToken } from "../auth/graph.js";
import { F_SECRET, directoryOf } from "../modules/sso/repo.js";
import type { CalendarEvent } from "./ics.js";
import { unreadBody, warnIgnored } from "../logging/ignored.js";

/** What placing appointments in Outlook needs: the database, the keyring and the configuration. */
export interface OutlookDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
}

/** The permission the Entra app needs, shown to administrators. */
export const OUTLOOK_PERMISSION = "Calendars.ReadWrite";

let configured: OutlookDeps | null = null;
/** Set once by the services; without it (or without a set-up organisation) nothing goes to Outlook. */
export function configureOutlook(deps: OutlookDeps | null): void {
  configured = deps;
}

interface Target {
  clientId: string;
  clientSecret: string;
  issuer: string;
  mailbox: string;
}
async function target(tx: Tx, tenantId: string, userId: string): Promise<Target | null> {
  const [t] = await tx<Target[]>`
    select c.client_id, c.client_secret, c.issuer,
      coalesce(
        (select m.aad_object_id from teams_members m where m.tenant_id = ${tenantId} and m.user_id = ${userId}),
        (select p.external_id from knowledge_person_principals p
          where p.tenant_id = ${tenantId} and p.user_id = ${userId} and p.kind = 'user' and p.system = 'entra' limit 1),
        u.email) as mailbox
    from outlook_calendars o join sso_connections c on c.id = o.connection_id and c.active and c.provider = 'microsoft'
    join users u on u.id = ${userId} and u.tenant_id = ${tenantId} and u.erased_at is null and u.suspended_at is null
    where o.tenant_id = ${tenantId}`;
  return t ?? null;
}

const tokens = new Map<string, { value: string; expiresAt: number }>();
async function graphToken(deps: OutlookDeps, tenantId: string, t: Target & { secret: string }): Promise<string> {
  const key = `${tenantId}:${t.clientId}`;
  let token = tokens.get(key);
  if (!token || token.expiresAt < Date.now() + 60_000) {
    tokens.set(
      key,
      (token = await clientCredentialsToken(deps.config.msGraph, {
        tenantId: directoryOf(t.issuer)!,
        clientId: t.clientId,
        clientSecret: t.secret,
      })),
    );
  }
  return token.value;
}

const html = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const graphTime = (d: Date) => ({ dateTime: d.toISOString().replace(/Z$/, ""), timeZone: "UTC" });
const body = (e: CalendarEvent) => ({
  subject: e.title.slice(0, 255),
  body: {
    contentType: "HTML",
    content: `${e.description ? `<p>${html(e.description).replace(/\n/g, "<br>")}</p>` : ""}<p><a href="${html(e.url)}">${html(e.url)}</a></p>`,
  },
  start: graphTime(e.start),
  end: graphTime(e.end),
  ...(e.location ? { location: { displayName: e.location.slice(0, 255) } } : {}),
  showAs: "busy",
  isReminderOn: true,
  reminderMinutesBeforeStart: 15,
});

/** Records the last error for administrators, or clears it. */
async function note(sql: Sql, tenantId: string, error: string | null) {
  await withTenant(
    sql,
    { tenantId },
    (tx) =>
      tx`update outlook_calendars set last_error = ${error?.slice(0, 500) ?? null}, last_used_at = now() where tenant_id = ${tenantId}`,
  ).catch(
    warnIgnored("calendar.outlook-note", "the Outlook calendar's last error couldn't be noted on the connection"),
  );
}

/** One call to the person's mailbox in Microsoft Graph. */
type GraphCall = (method: string, path: string, json?: unknown) => Promise<Response>;

/**
 * Deletes, updates or makes one event in Outlook and says what Outlook holds for it now (null: nothing);
 * throws when Graph refuses.
 */
async function placeOne(
  call: GraphCall,
  e: CalendarEvent,
  eventId: string | undefined,
): Promise<{ uid: string; eventId: string | null }> {
  if (e.cancelled) {
    const res = await call("DELETE", `/events/${encodeURIComponent(eventId!)}`);
    if (!res.ok && res.status !== 404) throw new Error(`Microsoft Graph answered ${res.status}`);
    return { uid: e.uid, eventId: null };
  }
  if (eventId) {
    const res = await call("PATCH", `/events/${encodeURIComponent(eventId)}`, body(e));
    if (res.ok) return { uid: e.uid, eventId };
    // Deleted in Outlook meanwhile: the changed appointment comes back.
    if (res.status !== 404) throw new Error(`Microsoft Graph answered ${res.status}`);
  }
  // transactionId keeps a request Graph received twice from making the entry twice.
  const res = await call("POST", "/calendar/events", { ...body(e), transactionId: `${e.uid}:${Date.now()}` });
  const made = (await res.json().catch(unreadBody("calendar.outlook", {}))) as {
    id?: string;
    error?: { code?: string; message?: string };
  };
  if (!res.ok || !made.id)
    throw new Error(`Microsoft Graph answered ${res.status}${made.error?.code ? ` ${made.error.code}` : ""}`);
  return { uid: e.uid, eventId: made.id };
}

/**
 * Puts the events into the person's Outlook calendar, updates the ones already there, and deletes
 * cancelled ones. Answers the UIDs Outlook now holds correctly; the mail carries a calendar file
 * for the others (none when the organisation hasn't set it up or Outlook refused). Only a `fresh`
 * booking makes new entries: a change or cancellation of an appointment the person got as a
 * calendar file before goes out as a file again, or they would have it twice.
 */
export async function placeInOutlook(
  tenantId: string,
  userId: string,
  events: CalendarEvent[],
  { fresh }: { fresh: boolean },
  deps: OutlookDeps | null = configured,
): Promise<Set<string>> {
  const done = new Set<string>();
  if (!deps || !events.length) return done;
  const found = await withTenant(deps.sql, { tenantId }, async (tx) => {
    const t = await target(tx, tenantId, userId);
    if (!t || !directoryOf(t.issuer)) return null;
    const known = await tx<{ uid: string; eventId: string }[]>`
      select uid, event_id from outlook_events where tenant_id = ${tenantId} and user_id = ${userId} and uid = any(${events.map((e) => e.uid)})`;
    return {
      t: { ...t, secret: await deps.keyring.decrypt(tx, tenantId, F_SECRET, t.clientSecret) },
      known: new Map(known.map((k) => [k.uid, k.eventId])),
    };
  });
  if (!found) return done;
  const { t, known } = found;
  const graph = deps.config.msGraph.graphUrl.replace(/\/$/, "");
  const base = `${graph}/v1.0/users/${encodeURIComponent(t.mailbox)}`;
  let token: string;
  try {
    token = await graphToken(deps, tenantId, t);
  } catch (err) {
    await note(deps.sql, tenantId, (err as Error).message);
    return done;
  }
  const call: GraphCall = (method, path, json) =>
    fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(json ? { "content-type": "application/json" } : {}) },
      ...(json ? { body: JSON.stringify(json) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
  const placed: { uid: string; eventId: string | null }[] = [];
  let error: string | null = null;
  for (const e of events) {
    const eventId = known.get(e.uid);
    if (!eventId && (e.cancelled || !fresh)) continue;
    try {
      placed.push(await placeOne(call, e, eventId));
    } catch (err) {
      error = (err as Error).message;
    }
  }
  await withTenant(deps.sql, { tenantId }, async (tx) => {
    for (const p of placed) {
      if (p.eventId) {
        await tx`insert into outlook_events (tenant_id, user_id, uid, event_id) values (${tenantId}, ${userId}, ${p.uid}, ${p.eventId})
          on conflict (tenant_id, user_id, uid) do update set event_id = excluded.event_id, updated_at = now()`;
      } else {
        await tx`delete from outlook_events where tenant_id = ${tenantId} and user_id = ${userId} and uid = ${p.uid}`;
      }
    }
  });
  await note(deps.sql, tenantId, error);
  for (const p of placed) done.add(p.uid);
  return done;
}
