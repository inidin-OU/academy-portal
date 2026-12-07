/*
 * The maintenance mails (ADR 0284): one to every person with an account when a window is announced,
 * one to the same people when it moves (changed_at) or is cancelled. The console only sets the
 * window's fields; this worker sends in small batches and notes every send in maintenance_notices,
 * so a run that stops half way goes on without mailing anyone twice. A person with several accounts
 * (one per organisation, ADR 0023) gets one mail: the notices are looked up by address.
 *
 * And one more (live_affected): the hosts, presenters and registered participants
 * of every live session in an announced window's time are told that their session falls into it,
 * one mail per person and window listing their sessions. A move that brings further sessions in
 * tells their people too; nobody gets it twice for one window.
 *
 * A send that fails (the relay down for a minute) is tried again in a
 * later round, after a pause that grows with each try, MAX_TRIES times at most; then it stays failed
 * for the console. A mail that went out is never sent again: the rows are looked up by address.
 */

import { withTenant, type Sql } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import { maintenanceDetails, maintenanceLiveDetails, renderMail } from "../mail/templates.js";
import type { Locale } from "@academy/contracts";
import { platformTimeZone } from "../time/platform-zone.js";

/** The kinds of maintenance mail, one notice row per kind, window and account. */
export type NoticeKind = "announced" | "changed" | "cancelled" | "live_affected";

/** Mails per round, and how often a round runs: about 600 an hour, gentle on the relay. */
export const BATCH = 25;
/** How often a round of maintenance mails runs, in milliseconds. */
export const EVERY_MS = 15_000;

/** Tries of one mail before it stays failed, and the pause after the 1st, 2nd, 3rd … failed try. */
export const MAX_TRIES = 5;
/** The pause, in seconds, after the 1st, 2nd, 3rd … failed try of one mail. */
export const RETRY_PAUSES_S = [30, 120, 600, 3600];
const EPOCH = new Date(0);

/**
 * Whether the notice row `n` settles its mail for the address: sent (for a change: since the
 * change), or failed and either out of tries or still in its pause. A failure before `since` (of a
 * change before the current one) settles nothing.
 */
const settled = (sql: Sql, since: Date = EPOCH) => sql`(n.sent_at >= ${since}
  or n.error is not null and coalesce(n.tried_at, '-infinity') >= ${since}
    and (n.attempts >= ${MAX_TRIES} or n.tried_at > now() - make_interval(secs => (${RETRY_PAUSES_S}::int[])[least(greatest(n.attempts, 1), ${RETRY_PAUSES_S.length})])))`;

/** Notes a sent mail: settled for good. */
async function noteSent(sql: Sql, windowId: string, accountId: string, kind: NoticeKind) {
  await sql`
    insert into maintenance_notices as n (window_id, account_id, kind, sent_at, error, attempts, tried_at) values (${windowId}, ${accountId}, ${kind}, now(), null, 0, now())
    on conflict (window_id, account_id, kind) do update set sent_at = now(), error = null, attempts = 0, tried_at = now()`;
}

/** One notice row's key: the window, the account it is for and the kind of mail. */
interface NoticeKey {
  windowId: string;
  accountId: string;
  kind: NoticeKind;
}

/**
 * Notes a failed try and returns the tries so far. A row from before `since` (an earlier change)
 * starts the count anew and no longer counts as sent.
 */
async function noteFailed(sql: Sql, notice: NoticeKey, err: unknown, since: Date = EPOCH): Promise<number> {
  const { windowId, accountId, kind } = notice;
  const error = String(err instanceof Error ? err.message : err).slice(0, 300);
  const [row] = await sql<{ attempts: number }[]>`
    insert into maintenance_notices as n (window_id, account_id, kind, sent_at, error, attempts, tried_at) values (${windowId}, ${accountId}, ${kind}, null, ${error}, 1, now())
    on conflict (window_id, account_id, kind) do update set
      error = excluded.error,
      sent_at = case when n.sent_at >= ${since} then n.sent_at end,
      attempts = case when coalesce(n.tried_at, '-infinity') >= ${since} then n.attempts + 1 else 1 end,
      tried_at = now()
    returning attempts`;
  return row?.attempts ?? 1;
}

interface Window {
  id: string;
  startsAt: Date;
  plannedEndAt: Date;
  lockStart: Date | null;
  publicNote: Record<string, unknown>;
  announcedAt: Date | null;
  changedAt: Date | null;
  cancelledAt: Date | null;
}

interface Recipient {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
  /** The account's zone: the mail names the window's times in it (ADR 0535 addendum Z6). */
  zone: string;
}

/** English for a European audience: day before month, 24 hours. */
const dateLocale = (language: string) => (language === "en" ? "en-GB" : language);

const valid = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
/** The recipient's zone, else the platform's. */
const zoneOr = (tz: string) => (valid(tz) ? tz : platformTimeZone());

/**
 * "Friday, 14 November 2026, 16:00–17:30 EST (22:00–23:30 CET)", in the person's language and zone (ADR 0535 addendum
 * Z6); beside it the platform's time, which runs the window, where it differs. The end with its date when it falls
 * on another day.
 */
export function windowWhen(language: string, start: Date, end: Date, timeZone: string): string {
  const locale = dateLocale(language);
  const tz = zoneOr(timeZone);
  const day = (d: Date, zone: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: zone,
    }).format(d);
  const time = (d: Date, zone: string) =>
    new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(d);
  const zoneName = (d: Date, zone: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: "short" })
      .formatToParts(d)
      .find((p) => p.type === "timeZoneName")?.value ?? zone;
  const sameDay = day(start, tz) === day(end, tz);
  const local = `${day(start, tz)}, ${time(start, tz)}–${sameDay ? "" : `${day(end, tz)}, `}${time(end, tz)} ${zoneName(start, tz)}`;
  const platform = platformTimeZone();
  const apart = time(start, tz) !== time(start, platform) || time(end, tz) !== time(end, platform);
  return apart ? `${local} (${time(start, platform)}–${time(end, platform)} ${zoneName(start, platform)})` : local;
}

/** The start alone, for "sign out before …": its time with the zone. */
const startTime = (language: string, start: Date, timeZone: string) => {
  const tz = zoneOr(timeZone);
  return new Intl.DateTimeFormat(dateLocale(language), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
    timeZoneName: "short",
  }).format(start);
};

const noteFor = (raw: Record<string, unknown>, locale: string): string | null => {
  const pick = raw[locale] ?? raw.en ?? Object.values(raw)[0];
  return typeof pick === "string" && pick.trim() ? pick.trim().slice(0, 300) : null;
};

/** Windows with mail to send, and which kind. */
async function due(sql: Sql): Promise<{ window: Window; kind: NoticeKind }[]> {
  const rows = await sql<Window[]>`
    select w.id, w.starts_at, w.planned_end_at, w.public_note, w.announced_at, w.changed_at, w.cancelled_at,
      least(w.locked_at, case when w.announced_at is not null then w.starts_at end) as lock_start
    from maintenance_windows w
    where w.announced_at is not null and w.ended_at is null
      and (w.cancelled_at is null and w.locked_at is null and w.starts_at > now()
        or w.cancelled_at > now() - interval '7 days')
    order by w.starts_at`;
  return rows.flatMap((w): { window: Window; kind: NoticeKind }[] =>
    w.cancelledAt
      ? [{ window: w, kind: "cancelled" }]
      : [{ window: w, kind: "announced" }, ...(w.changedAt ? [{ window: w, kind: "changed" as const }] : [])],
  );
}

/**
 * Who still gets this kind of mail, one account per address (the oldest).
 * - announced: everyone with a confirmed address and a membership in force (or a platform account);
 * - changed: who was told before the change and not of this change yet;
 * - cancelled: who was told of the window and not yet of the cancellation.
 */
async function recipients(sql: Sql, w: Window, kind: NoticeKind, limit: number): Promise<Recipient[]> {
  const toldBefore = (
    k: NoticeKind,
  ) => sql`exists (select 1 from maintenance_notices n join accounts b on b.id = n.account_id
    where n.window_id = ${w.id} and n.kind = ${k} and n.sent_at is not null and b.email = a.email)`;
  // Not settled for this address yet: neither sent nor failed and resting (or out of tries).
  const notYet =
    kind === "changed"
      ? sql`not exists (select 1 from maintenance_notices n join accounts b on b.id = n.account_id
          where n.window_id = ${w.id} and n.kind = 'changed' and b.email = a.email and ${settled(sql, w.changedAt!)})
        and not exists (select 1 from maintenance_notices n join accounts b on b.id = n.account_id
          where n.window_id = ${w.id} and n.kind = 'announced' and b.email = a.email and n.sent_at >= ${w.changedAt})`
      : sql`not exists (select 1 from maintenance_notices n join accounts b on b.id = n.account_id
          where n.window_id = ${w.id} and n.kind = ${kind} and b.email = a.email and ${settled(sql)})`;
  const who =
    kind === "announced"
      ? sql`(a.email_verified_at is not null or a.last_sign_in_at is not null)
        and (a.tenant_id is null or exists (select 1 from users u where u.account_id = a.id and u.erased_at is null and u.suspended_at is null))`
      : toldBefore("announced");
  return sql<Recipient[]>`
    select id, email, name, locale, zone from (
      select distinct on (a.email) a.id, a.email, a.name, a.locale,
        coalesce(a.time_zone, a.detected_time_zone, (select t.time_zone from tenants t where t.id = a.tenant_id), ${platformTimeZone()}) as zone
      from accounts a
      where a.email not like '%.invalid' and ${who} and ${notYet}
      order by a.email, a.created_at, a.id
    ) r order by r.id limit ${limit}`;
}

/** A live session's start for its line in the mail: day, time and zone, in the person's language. */
const sessionStart = (language: string, start: Date, timeZone: string) => {
  const tz = zoneOr(timeZone);
  return new Intl.DateTimeFormat(dateLocale(language), {
    weekday: "short",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
    timeZoneName: "short",
  }).format(start);
};

interface LiveSession {
  id: string;
  tenantId: string;
  title: string;
  scheduledStart: Date;
}
interface LivePerson {
  accountId: string;
  email: string;
  name: string;
  locale: Locale | null;
  zone: string;
  hosts: boolean;
  sessions: LiveSession[];
}

/**
 * Who of the live sessions in a window's time hasn't been told yet (or is due another try after a
 * failed send): hosts, presenters and active registrations, one entry per address (the oldest
 * account) with its sessions. Each organisation's rows are read in its own tenant context, as the
 * lock does (maintenance-lock.ts).
 */
export async function livePeople(
  sql: Sql,
  w: { id: string; startsAt: Date; plannedEndAt: Date; lockStart: Date | null },
): Promise<LivePerson[]> {
  const from = w.lockStart ?? w.startsAt;
  const sessions = await sql<LiveSession[]>`
    select id, tenant_id, title, scheduled_start from live_sessions
    where status in ('scheduled', 'live') and scheduled_start < ${w.plannedEndAt}
      and scheduled_start + make_interval(mins => duration_minutes) > ${from}
    order by scheduled_start, id limit 500`;
  const byEmail = new Map<string, LivePerson>();
  for (const s of sessions) {
    // Who takes part, in the organisation's own context; their accounts outside it, as the other mails read them.
    const takers = await withTenant(
      sql,
      { tenantId: s.tenantId, system: true },
      (tx) => tx<{ userId: string; hosts: boolean }[]>`
      select p.user_id, bool_or(p.hosts) as hosts from (
        select host_id as user_id, true as hosts from live_sessions where id = ${s.id}
        union all select user_id, true from live_session_presenters where session_id = ${s.id}
        union all select user_id, false from live_registrations where session_id = ${s.id} and status = 'active'
      ) p group by p.user_id`,
    );
    if (!takers.length) continue;
    const hosting = new Map(takers.map((t) => [t.userId, t.hosts]));
    const people = (
      await sql<
        { userId: string; accountId: string; email: string; name: string; locale: Locale | null; zone: string }[]
      >`
      select u.id as user_id, a.id as account_id, a.email, a.name, a.locale,
        coalesce(a.time_zone, a.detected_time_zone, (select t.time_zone from tenants t where t.id = a.tenant_id), ${platformTimeZone()}) as zone
      from users u join accounts a on a.id = u.account_id
      where u.id = any(${[...hosting.keys()]}::uuid[]) and u.erased_at is null and u.suspended_at is null and a.email not like '%.invalid'
      order by a.created_at, a.id`
    ).map((r) => ({ ...r, hosts: hosting.get(r.userId) ?? false }));
    for (const p of people) {
      const known = byEmail.get(p.email);
      if (!known)
        byEmail.set(p.email, {
          accountId: p.accountId,
          email: p.email,
          name: p.name,
          locale: p.locale,
          zone: p.zone,
          hosts: p.hosts,
          sessions: [s],
        });
      else {
        if (!known.sessions.some((x) => x.id === s.id)) known.sessions.push(s);
        known.hosts ||= p.hosts;
      }
    }
  }
  if (!byEmail.size) return [];
  const told = new Set(
    (
      await sql<{ email: string }[]>`
    select distinct b.email from maintenance_notices n join accounts b on b.id = n.account_id
    where n.window_id = ${w.id} and n.kind = 'live_affected' and b.email = any(${[...byEmail.keys()]}::text[]) and ${settled(sql)}`
    ).map((r) => r.email),
  );
  return [...byEmail.values()].filter((p) => !told.has(p.email));
}

/** What the maintenance mail worker needs: the database, the mailer, the portal link and a log. */
export interface MaintenanceMailDeps {
  sql: Sql;
  mailer: Mailer;
  webUrl: string;
  log: { error(obj: unknown, msg?: string): void; info?(obj: unknown, msg?: string): void };
}

/** One round: up to `batch` mails over every window that has some to send. Returns how many went out. */
export async function sendMaintenanceMails(deps: MaintenanceMailDeps, batch = BATCH): Promise<number> {
  const { sql, mailer, webUrl } = deps;
  let left = batch;
  let sent = 0;
  for (const { window: w, kind } of await due(sql)) {
    if (left <= 0) break;
    for (const r of await recipients(sql, w, kind, left)) {
      left--;
      const locale = r.locale ?? "en";
      const when = windowWhen(locale, w.lockStart ?? w.startsAt, w.plannedEndAt, r.zone);
      const mail = renderMail(`maintenance_${kind}`, r.locale, r.email, {
        name: r.name || r.email,
        organisation: "",
        link: webUrl,
        when,
        ...(kind === "cancelled"
          ? {}
          : {
              details: maintenanceDetails(
                r.locale,
                startTime(locale, w.lockStart ?? w.startsAt, r.zone),
                noteFor(w.publicNote ?? {}, locale),
              ),
            }),
      });
      try {
        await mailer.send(mail);
        await noteSent(sql, w.id, r.id, kind);
        sent++;
      } catch (err) {
        // Noted: tried again after a pause, MAX_TRIES times at most; the console shows how many failed.
        const tries = await noteFailed(
          sql,
          { windowId: w.id, accountId: r.id, kind },
          err,
          kind === "changed" ? w.changedAt! : EPOCH,
        );
        deps.log.error({ err, window: w.id, kind, tries, last: tries >= MAX_TRIES }, "maintenance mail failed");
      }
    }
  }
  return sent;
}

/**
 * One round of the live sessions' notices: up to `batch` mails to the people of the
 * live sessions in each announced window's time, once per person and window. Returns how many went out.
 */
export async function sendMaintenanceLiveMails(deps: MaintenanceMailDeps, batch = BATCH): Promise<number> {
  const { sql, mailer, webUrl } = deps;
  let left = batch;
  let sent = 0;
  for (const { window: w, kind } of await due(sql)) {
    if (left <= 0) break;
    if (kind !== "announced") continue;
    for (const p of (await livePeople(sql, w)).slice(0, left)) {
      left--;
      const locale = p.locale ?? "en";
      const mail = renderMail("maintenance_live_affected", p.locale, p.email, {
        name: p.name || p.email,
        organisation: "",
        link: webUrl,
        when: windowWhen(locale, w.lockStart ?? w.startsAt, w.plannedEndAt, p.zone),
        details: maintenanceLiveDetails(
          p.locale,
          p.sessions.map((x) => `${x.title}, ${sessionStart(locale, x.scheduledStart, p.zone)}`),
          p.hosts,
        ),
      });
      try {
        await mailer.send(mail);
        await noteSent(sql, w.id, p.accountId, "live_affected");
        sent++;
      } catch (err) {
        const tries = await noteFailed(sql, { windowId: w.id, accountId: p.accountId, kind: "live_affected" }, err);
        deps.log.error(
          { err, window: w.id, kind: "live_affected", tries, last: tries >= MAX_TRIES },
          "maintenance mail failed",
        );
      }
    }
  }
  return sent;
}

/** Sends in rounds while the API runs; part of the background work, so it rests during a lock. */
export class MaintenanceMailer {
  private timer: NodeJS.Timeout | undefined;
  private round: Promise<unknown> | undefined;

  constructor(private readonly deps: MaintenanceMailDeps) {}

  start(everyMs = EVERY_MS) {
    this.timer = setInterval(() => {
      this.round ??= sendMaintenanceMails(this.deps)
        .then((n) => (n < BATCH ? sendMaintenanceLiveMails(this.deps, BATCH - n) : 0))
        .catch((err: unknown) => this.deps.log.error({ err }, "maintenance mails failed"))
        .finally(() => (this.round = undefined));
    }, everyMs);
    this.timer.unref();
  }

  async stop() {
    clearInterval(this.timer);
    await this.round;
  }
}
