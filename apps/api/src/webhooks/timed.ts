import type { Sql } from "../db/client.js";
import { now } from "../time/clock.js";
import { tenantZoneOfSql } from "../time/customer.js";

/**
 * Events that come from time passing, not from a change: a required training due within seven
 * days, overdue (for a week after its due date), or a completed one whose validity ends within
 * thirty days; and once a week each team's overview. Run with the hourly training sweep; each is queued once per subscription and round
 * (`dedupe_key`), and only for organisations that subscribed to it.
 */
export async function emitTimedWebhookEvents(sql: Sql): Promise<void> {
  const subscribed = (type: string) => sql`
    exists (select 1 from webhook_subscriptions s where s.tenant_id = r.tenant_id and s.active and ${type} = any(s.events))
  `;
  const active = sql`
    join training_requirements q on q.id = r.requirement_id and q.archived_at is null
    join users u on u.id = r.user_id and u.erased_at is null and u.suspended_at is null
  `;
  await sql`
    select webhook_emit(r.tenant_id, 'training.due_soon', 'training-records/' || r.id, webhook_training_data(r), 'training.due_soon:' || r.id)
    from training_records r ${active}
    where r.status = 'open' and r.due_at > now() and r.due_at <= now() + interval '7 days' and ${subscribed("training.due_soon")}
  `;
  await sql`
    select webhook_emit(r.tenant_id, 'training.overdue', 'training-records/' || r.id, webhook_training_data(r), 'training.overdue:' || r.id)
    from training_records r ${active}
    where r.status = 'open' and q.kind = 'mandatory' and r.due_at <= now() and r.due_at > now() - interval '7 days' and ${subscribed("training.overdue")}
  `;
  // Only the latest round counts: a renewal that is already open or done supersedes it.
  await sql`
    select webhook_emit(r.tenant_id, 'training.expiring', 'training-records/' || r.id, webhook_training_data(r), 'training.expiring:' || r.id)
    from training_records r ${active}
    where r.status = 'completed' and r.valid_until > now() and r.valid_until <= now() + interval '30 days'
      and not exists (
        select 1 from training_records n where n.requirement_id = r.requirement_id and n.user_id = r.user_id and n.id <> r.id
          and n.status <> 'dropped' and coalesce(n.completed_at, n.opened_at) > r.completed_at
      )
      and ${subscribed("training.expiring")}
  `;
  // Certificate expiry follows the signed credential, not a subsequently edited
  // training record. Per-certificate deduplication also covers parallel sweeps.
  await sql`
    select webhook_emit(b.tenant_id, 'certificate.expiring', 'certificates/' || b.id,
      webhook_certificate_data(b), 'certificate.expiring:' || b.id)
    from badges b join users u on u.id=b.user_id and u.erased_at is null and u.suspended_at is null
    where b.revoked_at is null and (b.credential->>'validUntil')::timestamptz > now()
      and (b.credential->>'validUntil')::timestamptz <= now() + interval '30 days'
      and exists (select 1 from webhook_subscriptions s where s.tenant_id=b.tenant_id and s.active and 'certificate.expiring'=any(s.events))
  `;
  // Each team's week ahead, once per ISO week of its organisation (the first sweep in the organisation's week, in its
  // own zone: ADR 0535, stage 2): counts only, no names.
  const week = sql`(${now()}::timestamptz at time zone ${tenantZoneOfSql(sql, "t.tenant_id")})`;
  await sql`
    select webhook_emit(t.tenant_id, 'team.training_overview', 'teams/' || t.id,
      jsonb_build_object('teamId', t.id, 'week', to_char(${week}, 'IYYY-"W"IW'),
        'people', (select count(*) from team_members m join users u on u.id = m.user_id and u.erased_at is null and u.suspended_at is null where m.team_id = t.id),
        'overdue', c.overdue, 'dueSoon', c.due_soon, 'expiring', c.expiring),
      'team.training_overview:' || t.id || ':' || to_char(${week}, 'IYYY-IW'))
    from teams t
    cross join lateral (
      select
        count(*) filter (where r.status = 'open' and r.due_at <= now())::int as overdue,
        count(*) filter (where r.status = 'open' and r.due_at > now() and r.due_at <= now() + interval '14 days')::int as due_soon,
        count(*) filter (where r.status = 'completed' and r.valid_until > now() and r.valid_until <= now() + interval '30 days'
          and not exists (select 1 from training_records n where n.requirement_id = r.requirement_id and n.user_id = r.user_id and n.id <> r.id
            and n.status <> 'dropped' and coalesce(n.completed_at, n.opened_at) > r.completed_at))::int as expiring
      from training_requirements q
      join training_records r on r.requirement_id = q.id
      join users u on u.id = r.user_id and u.erased_at is null and u.suspended_at is null
      where q.team_id = t.id and q.kind = 'mandatory' and q.archived_at is null
    ) c
    where exists (select 1 from training_requirements q where q.team_id = t.id and q.kind = 'mandatory' and q.archived_at is null)
      and exists (select 1 from webhook_subscriptions s where s.tenant_id = t.tenant_id and s.active and 'team.training_overview' = any(s.events))
  `;
}
