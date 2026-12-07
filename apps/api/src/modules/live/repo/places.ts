/** Places in a session: who holds one, who waits first, who paid, and why a registration is refused. */
import type { Tx } from "../../../db/client.js";
import type { SessionRow } from "./sessions.js";

/** Why a registration was refused: the session is over, full or called off. */
export class RegistrationError extends Error {
  constructor(readonly code: "ended" | "full" | "cancelled") {
    super(code);
  }
}

/** Places are taken by registrations and by checkouts still open (for up to an hour). */
export async function placesTaken(tx: Tx, sessionId: string, exceptUser?: string): Promise<number> {
  return (await placesTakenMany(tx, [sessionId], exceptUser)).get(sessionId) ?? 0;
}

/** The places taken of several sessions in one query; a session without any is missing. */
export async function placesTakenMany(tx: Tx, sessionIds: string[], exceptUser?: string): Promise<Map<string, number>> {
  if (!sessionIds.length) return new Map();
  const rows = await tx<{ id: string; n: number }[]>`
    select s.id, count(distinct occupied.user_id)::int as n from live_sessions s cross join lateral (
      select r.user_id from live_registrations r where r.session_id=s.id and r.status='active'
      union
      select o.user_id from orders o join live_sessions os on os.id=o.live_session_id
        where (os.id=s.id or (s.series_id is not null and os.series_id=s.series_id)) and o.status = 'pending' and
          (s.waitlist_enabled or o.payment_method='invoice' or o.created_at>now()-interval '1 hour')
      union
      select w.user_id from live_waitlist w where w.group_id=coalesce(s.series_id,s.id)
        and w.state='offered' and w.offered_until>now()
    ) occupied
    where s.id = any(${sessionIds}::uuid[]) and ${exceptUser ? tx`occupied.user_id<>${exceptUser}` : tx`true`}
    group by s.id
  `;
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Whether people are waiting for a place ahead of this person (who holds no offer of their own). */
export async function queueHasPriority(tx: Tx, s: SessionRow, userId: string): Promise<boolean> {
  const [r] = await tx`select 1 from live_waitlist w where w.group_id=${s.seriesId ?? s.id} and w.state='waiting'
    and not exists(select 1 from live_waitlist own where own.group_id=w.group_id and own.user_id=${userId} and own.state='offered' and own.offered_until>now()) limit 1`;
  return !!r;
}

/** Whether this person paid for the session or its series, or was let in while the payment is open. */
export async function hasPaidLiveAccess(tx: Tx, s: SessionRow, userId: string): Promise<boolean> {
  const [paid] = await tx`select 1 from orders o join live_sessions d on d.id=o.live_session_id
    where coalesce(d.series_id,d.id)=${s.seriesId ?? s.id} and o.user_id=${userId}
      and (o.status='paid' or (o.status='pending' and o.access_granted_at is not null)) limit 1`;
  return !!paid;
}
