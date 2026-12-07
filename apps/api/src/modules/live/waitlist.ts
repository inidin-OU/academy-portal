/** The waiting list of full live sessions: joining, leaving, offers and promotion into free places. */
import type { LiveWaitlistEntry, LiveWaitlistView, Locale } from "@academy/contracts";
import { withTenant, type Tx, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import type { Mailer } from "../../mail/mailer.js";
import { lockLive } from "./logistics-common.js";
import * as repo from "./repo.js";
import { sendRegistrationMail } from "./mail.js";
import { waitlistMail } from "./waitlist-mail.js";
/** A row of live_waitlist as the queue reads and writes it. */
export interface QueueRow {
  id: string;
  tenantId: string;
  groupId: string;
  sessionId: string;
  userId: string;
  source: "catalog" | "invite";
  state: LiveWaitlistEntry["state"];
  queuedAt: Date;
  offeredUntil: Date | null;
  timeZone: string | null;
  revision: number;
}
const group = (s: repo.SessionRecord) => s.seriesId ?? s.id;
async function notify(tx: Tx, w: QueueRow, actorId: string | null = null) {
  await tx`insert into live_waitlist_mail(tenant_id,entry_id,revision,state) values(${w.tenantId},${w.id},${w.revision},${w.state}) on conflict do nothing`;
  await audit(tx, {
    tenantId: w.tenantId,
    actorId,
    action: "live.waitlist_" + w.state,
    target: w.id,
    details: { sessionId: w.sessionId },
  });
}
async function transition(
  tx: Tx,
  w: QueueRow,
  state: QueueRow["state"],
  until: Date | null = null,
  actorId: string | null = null,
) {
  const [updated] = await tx<
    QueueRow[]
  >`update live_waitlist set state=${state},offered_until=${until},revision=revision+1 where id=${w.id} returning *`;
  await notify(tx, updated!, actorId);
}
/** The viewer's place on a session's waiting list, whether they are registered and whether the list is open. */
export async function waitlistView(tx: Tx, s: repo.SessionRecord, userId: string): Promise<LiveWaitlistView> {
  const [w] = await tx<QueueRow[]>`select * from live_waitlist where group_id=${group(s)} and user_id=${userId}`;
  const [reg] =
    await tx`select 1 from live_registrations where session_id=${s.id} and user_id=${userId} and status='active'`;
  let entry: LiveWaitlistEntry | null = null;
  if (w) {
    const [n] = await tx<
      { n: number }[]
    >`select count(*)::int as n from live_waitlist where group_id=${group(s)} and state='waiting' and (queued_at,id)<=(select queued_at,id from live_waitlist where id=${w.id})`;
    entry = {
      id: w.id,
      state: w.state,
      queuedAt: w.queuedAt.toISOString(),
      offeredUntil: w.offeredUntil?.toISOString() ?? null,
      position: w.state === "waiting" ? n!.n : null,
    };
  }
  return { entry, registered: !!reg, enabled: s.waitlistEnabled };
}
/** Puts someone on the waiting list of a full session (or its series); refused once the list is closed. */
export async function joinWaitlist(
  tx: Tx,
  s: repo.SessionRecord,
  userId: string,
  source: "catalog" | "invite",
  timeZone?: string,
) {
  await lockLive(tx, s.tenantId);
  s = (await repo.getSession(tx, s.id, userId))!;
  if (!s.waitlistEnabled || s.invitees || s.status !== "scheduled" || s.scheduledStart.getTime() <= Date.now())
    throw new HttpError(409, "waitlist_closed", "the waitlist is closed");
  const view = await waitlistView(tx, s, userId);
  if (view.registered) return view;
  if (view.entry && ["waiting", "offered"].includes(view.entry.state)) return view;
  const [w] = await tx<QueueRow[]>`insert into live_waitlist(tenant_id,group_id,session_id,user_id,source,time_zone)
    values(${s.tenantId},${group(s)},${s.id},${userId},${source},${timeZone ?? null})
    on conflict(group_id,user_id) do update set session_id=excluded.session_id,source=excluded.source,time_zone=excluded.time_zone,
      state='waiting',queued_at=clock_timestamp(),offered_until=null,revision=live_waitlist.revision+1 returning *`;
  await notify(tx, w!, userId);
  await reconcileWaitlist(tx, s);
  return waitlistView(tx, s, userId);
}
/** Takes someone off the waiting list (with `includeRegistered`, a promotion too) and refills the places. */
export async function leaveWaitlist(
  tx: Tx,
  s: repo.SessionRecord,
  userId: string,
  includeRegistered = false,
  actorId: string | null = userId,
) {
  await lockLive(tx, s.tenantId);
  const [w] = await tx<
    QueueRow[]
  >`select * from live_waitlist where group_id=${group(s)} and user_id=${userId} and (state in ('waiting','offered') or (${includeRegistered} and state='promoted'))`;
  if (w) await transition(tx, w, "cancelled", null, actorId);
  await reconcileWaitlist(tx, s);
}
/** Explicit bookings send their usual confirmation; suppress obsolete queue notices. */
export async function completeWaitlistBooking(tx: Tx, s: repo.SessionRecord, userId: string) {
  await lockLive(tx, s.tenantId);
  const [w] = await tx<QueueRow[]>`update live_waitlist set state='promoted',offered_until=null,revision=revision+1
    where group_id=${group(s)} and user_id=${userId} and state in ('waiting','offered','expired','cancelled') returning *`;
  if (w)
    await audit(tx, {
      tenantId: s.tenantId,
      actorId: userId,
      action: "live.waitlist_promoted",
      target: w.id,
      details: { sessionId: s.id },
    });
}
/** Under the shared booking lock, fill every remaining date or none; oldest requests win. */
export async function reconcileWaitlist(tx: Tx, s: repo.SessionRecord) {
  await lockLive(tx, s.tenantId);
  s = (await repo.getSession(tx, s.id))!;
  const dates = (await repo.seriesSessions(tx, s)).filter(
    (d) => d.status === "scheduled" && d.scheduledStart.getTime() > Date.now(),
  );
  const rows = await tx<
    QueueRow[]
  >`select * from live_waitlist where group_id=${group(s)} and state in ('waiting','offered') order by queued_at,id`;
  for (const w of rows) {
    if (!dates.length || dates.some((d) => !d.waitlistEnabled)) {
      await transition(tx, w, "cancelled");
      continue;
    }
    const [u] = await tx<
      { id: string }[]
    >`select id from users where id=${w.userId} and erased_at is null and suspended_at is null`;
    const [removed] =
      await tx`select 1 from live_participants p join live_sessions d on d.id=p.session_id where p.user_id=${w.userId} and p.removed_at is not null and coalesce(d.series_id,d.id)=${group(s)} limit 1`;
    if (!u || removed) {
      await transition(tx, w, "cancelled");
      continue;
    }
    const registered = await Promise.all(dates.map((d) => repo.getSession(tx, d.id, w.userId)));
    if (registered.every((d) => d!.viewerRegistered)) {
      await transition(tx, w, "promoted");
      continue;
    }
    if (
      registered.some(
        (d) =>
          w.source !== "invite" && d!.visibility !== "public" && (d!.visibility === "invite" || !d!.courseAccessible),
      )
    ) {
      await transition(tx, w, "cancelled");
      continue;
    }
    if (w.state === "offered") {
      if (w.offeredUntil!.getTime() <= Date.now()) await transition(tx, w, "expired");
      continue;
    }
    let available = true;
    for (const d of dates)
      if (d.capacity !== null && (await repo.placesTaken(tx, d.id, w.userId)) >= d.capacity) available = false;
    if (!available) break;
    const next = dates[0]!;
    const paidAccess = await repo.hasPaidLiveAccess(tx, s, w.userId);
    // All parts are one paid booking; changing a later date does not silently make it free.
    if (dates.some((d) => d.priceCents !== null) && !paidAccess) {
      await tx`update live_waitlist set session_id=${dates.find((d) => d.priceCents !== null)!.id} where id=${w.id}`;
      await transition(tx, w, "offered", new Date(Math.min(Date.now() + 24 * 3600000, next.scheduledStart.getTime())));
    } else {
      for (const d of dates)
        await repo.registerOne(tx, {
          s: d,
          userId: w.userId,
          source: paidAccess ? "purchase" : w.source,
          paid: false,
          fromWaitlist: true,
        });
      await tx`update live_waitlist set session_id=${next.id} where id=${w.id}`;
      await transition(tx, w, "promoted");
    }
  }
}
/** Durable queue survives restarts and retries transport failures. Stale notices are suppressed. */
export async function sweepLiveWaitlists(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  log: { error(o: unknown, m?: string): void },
) {
  const tenants = await sql<
    { tenantId: string }[]
  >`select distinct tenant_id from live_waitlist where state in ('waiting','offered') union select distinct tenant_id from live_waitlist_mail where sent_at is null`;
  for (const { tenantId } of tenants) {
    try {
      await withTenant(sql, { tenantId, system: true }, async (tx) => {
        await lockLive(tx, tenantId);
        const groups = await tx<
          { sessionId: string }[]
        >`select distinct on(group_id) session_id from live_waitlist where state in ('waiting','offered') order by group_id,queued_at`;
        for (const g of groups) {
          const s = await repo.getSession(tx, g.sessionId);
          if (s) await reconcileWaitlist(tx, s);
        }
      });
      // Serialize delivery across API replicas without locking booking while the mail service responds.
      await withTenant(sql, { tenantId, system: true }, async (tx) => {
        const [lease] = await tx<
          { ok: boolean }[]
        >`select pg_try_advisory_xact_lock(hashtext(${"waitlist-mail:" + tenantId})) as ok`;
        if (!lease!.ok) return;
        const messages = await tx<
          { id: string; entryId: string; revision: number; attempts: number }[]
        >`select * from live_waitlist_mail where sent_at is null and retry_at<=now() order by retry_at,id limit 50`;
        for (const m of messages) {
          const [w] = await tx<QueueRow[]>`select * from live_waitlist where id=${m.entryId}`;
          const [person] = w
            ? await tx<
                { id: string; email: string; name: string; locale: Locale | null }[]
              >`select id,email,name,locale from users where id=${w.userId} and erased_at is null and suspended_at is null`
            : [];
          const s = w ? await repo.getSession(tx, w.sessionId, w.userId) : undefined;
          if (
            !w ||
            !person ||
            !s ||
            w.revision !== m.revision ||
            (w.state === "promoted" && !s.viewerRegistered) ||
            (w.state === "offered" && w.offeredUntil!.getTime() <= Date.now())
          ) {
            await tx`update live_waitlist_mail set sent_at=now() where id=${m.id}`;
            continue;
          }
          const [org] = await tx<{ name: string }[]>`select name from tenants where id=${tenantId}`;
          try {
            if (w.state === "promoted") {
              const dates = (await repo.seriesSessions(tx, s)).filter(
                (d) => d.status === "scheduled" || d.status === "live",
              );
              if (dates.length)
                await sendRegistrationMail(mailer, webUrl, {
                  person,
                  session: dates[0]!,
                  organisation: org!.name,
                  timeZone: w.timeZone,
                  dates,
                });
            } else await mailer.send(waitlistMail(person, s, w, webUrl));
            await tx`update live_waitlist_mail set sent_at=now() where id=${m.id}`;
          } catch (e) {
            await tx`update live_waitlist_mail set attempts=attempts+1,retry_at=now()+make_interval(secs=>${Math.min(3600, 60 * 2 ** Math.min(m.attempts, 6))}) where id=${m.id}`;
            log.error({ err: e }, "waitlist mail failed");
          }
        }
      });
    } catch (e) {
      log.error({ err: e, tenantId }, "waitlist sweep failed");
    }
  }
}
