create or replace view ops_database as
select
  pg_database_size(current_database())::float8 as size_bytes,
  (select count(*) from pg_stat_activity where datname = current_database())::float8 as connections,
  current_setting('max_connections')::float8 as max_connections,
  coalesce((select extract(epoch from now() - min(xact_start)) from pg_stat_activity
    where datname = current_database() and xact_start is not null and state <> 'idle'), 0)::float8 as oldest_transaction_seconds,
  (select count(*) from pg_locks where not granted)::float8 as waiting_locks,
  coalesce(d.deadlocks, 0)::float8 as deadlocks_total,
  age(db.datfrozenxid)::float8 as transaction_id_age,
  case when coalesce(d.blks_hit + d.blks_read, 0) = 0 then 1 else d.blks_hit::float8 / (d.blks_hit + d.blks_read) end as cache_hit_ratio
from pg_database db
left join pg_stat_database d on d.datid = db.oid
where db.datname = current_database();
create or replace view ops_table_sizes as
select c.relname::text as table_name, pg_total_relation_size(c.oid)::float8 as bytes
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
order by pg_total_relation_size(c.oid) desc
limit 10;
create or replace view ops_queues as
select 'outbox'::text as queue, count(*)::float8 as open,
  coalesce(extract(epoch from now() - min(created_at)), 0)::float8 as oldest_seconds
from outbox where published_at is null
union all
select 'platform_jobs', count(*)::float8, coalesce(extract(epoch from now() - min(created_at)), 0)::float8
from platform_jobs where status in ('queued', 'running')
union all
select 'platform_jobs_failed', count(*)::float8, 0
from platform_jobs where status = 'failed' and finished_at > now() - interval '1 day'
union all
select 'webhook_deliveries', count(*)::float8, coalesce(extract(epoch from now() - min(created_at)), 0)::float8
from webhook_deliveries where status = 'pending'
union all
select 'webhook_deliveries_failed', count(*)::float8, 0
from webhook_deliveries where status = 'failed' and created_at > now() - interval '1 day'
union all
select 'kit_jobs', count(*)::float8, coalesce(extract(epoch from now() - min(created_at)), 0)::float8
from kit_jobs where status in ('queued', 'running', 'waiting')
union all
select 'kit_jobs_failed', count(*)::float8, 0
from kit_jobs where status = 'failed' and finished_at > now() - interval '1 day'
union all
select 'videos_processing', count(*)::float8, coalesce(extract(epoch from now() - min(created_at)), 0)::float8
from video_assets where status in ('queued', 'processing')
union all
select 'videos_failed', count(*)::float8, 0
from video_assets where status = 'failed'
union all
select 'erasure_replays', count(*)::float8, coalesce(extract(epoch from now() - min(first_tried_at)), 0)::float8
from erasure_replays
union all
select 'lab_execs', count(*)::float8, coalesce(extract(epoch from now() - min(created_at)), 0)::float8
from lab_execs where status in ('queued', 'running');
create or replace view ops_lab_nodes as
select
  left(n.id::text, 8) as node,
  case when n.tenant_id is null then 'shared' else 'own' end as pool,
  n.status,
  coalesce(substring(n.version from '^[0-9A-Za-z.+-]{1,40}$'), 'unknown') as version,
  coalesce(extract(epoch from now() - n.last_seen_at), -1)::float8 as heartbeat_age_seconds,
  m.load_per_cpu, m.memory_used_ratio, m.disk_used_ratio,
  coalesce((select (floor(max(x.sessions) / 5.0) * 5) from lab_node_minutes x
    where x.node_id = n.id and x.minute > now() - interval '1 hour'), 0)::float8 as sessions_peak_hour,
  coalesce((select (floor(max(x.running) / 5.0) * 5) from lab_node_minutes x
    where x.node_id = n.id and x.minute > now() - interval '1 hour'), 0)::float8 as running_peak_hour
from lab_nodes n
left join lateral (
  select (load1 / greatest(cpus, 1))::float8 as load_per_cpu,
    case when mem_total_mb > 0 then ((mem_total_mb - mem_free_mb)::float8 / mem_total_mb) end as memory_used_ratio,
    case when coalesce(disk_total_mb, 0) > 0 then ((disk_total_mb - disk_free_mb)::float8 / disk_total_mb) end as disk_used_ratio
  from lab_node_minutes where node_id = n.id order by minute desc limit 1
) m on true
where n.status <> 'removed';
create or replace view ops_lab_starts as
select
  (select count(*) from lab_start_refusals where at > now() - interval '1 hour')::float8 as refused_last_hour,
  coalesce((select percentile_cont(0.5) within group (order by extract(epoch from ready_at - started_at))
    from lab_sessions where ready_at is not null and started_at > now() - interval '1 hour'), 0)::float8 as wait_median_seconds,
  coalesce((select percentile_cont(0.95) within group (order by extract(epoch from ready_at - started_at))
    from lab_sessions where ready_at is not null and started_at > now() - interval '1 hour'), 0)::float8 as wait_slow_seconds;
create or replace view ops_ai_connections as
select
  case when vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible', 'azure') then vendor else 'other' end as vendor,
  case when tenant_id is null then 'platform' else 'organisation' end as scope,
  case when checked_at is null then 'unchecked' when check_error is null then 'ok' else 'failing' end as state,
  count(*)::float8 as connections,
  coalesce(max(extract(epoch from now() - checked_at)), -1)::float8 as oldest_check_seconds
from ai_connections
group by 1, 2, 3;
create or replace view ops_ai_budget as
select b.scope, coalesce(u.spent, 0) / b.budget as used_ratio
from (
  select case when tenant_id is null then 'platform' else 'organisation' end as scope, sum(monthly_budget_eur)::float8 as budget
  from ai_connections where monthly_budget_eur > 0 group by 1
) b
left join (
  select case when c.tenant_id is null then 'platform' else 'organisation' end as scope, sum(u.cost_eur)::float8 as spent
  from ai_usage u join ai_connections c on c.id = u.connection_id
  where u.created_at >= date_trunc('month', now()) and c.monthly_budget_eur > 0
  group by 1
) u on u.scope = b.scope;
create or replace view ops_restore_checks as
select
  coalesce((select status from restore_checks order by started_at desc limit 1), 'none') as last_status,
  coalesce((select extract(epoch from max(finished_at)) from restore_checks where status = 'passed'), 0)::float8 as last_passed_epoch,
  (select count(*) from restore_checks where status = 'failed' and started_at > now() - interval '35 days')::float8 as failed_recent;
create or replace view ops_maintenance as
select
  coalesce((
    select case when testing_since is not null then 'testing' when locked_at is not null then 'locked'
      when now() >= starts_at - interval '1 hour' then 'warning' else 'announced' end
    from maintenance_windows
    where cancelled_at is null and ended_at is null and announced_at is not null and planned_end_at > now() - interval '1 day'
    order by starts_at limit 1), 'none') as phase,
  (select count(*) from portal_deploys where status = 'waiting')::float8 as deploys_waiting;
create or replace view ops_migrations as
select coalesce(max(name), '') as latest from schema_migrations;
do $$
declare v record;
begin
  if exists (select from pg_roles where rolname = 'academy_monitor') then
    for v in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and c.relname like 'ops\_%' loop
      execute format('grant select on %I to academy_monitor', v.relname);
    end loop;
  end if;
end $$;
