-- deploy: contract
create or replace function ops_oldest_transaction_seconds() returns float8
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(extract(epoch from now() - min(xact_start)), 0)::float8 from pg_catalog.pg_stat_activity
  where datname = current_database() and xact_start is not null and state <> 'idle'
$$;
revoke all on function ops_oldest_transaction_seconds() from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_monitor') then
    grant execute on function ops_oldest_transaction_seconds() to academy_monitor;
  end if;
end $$;

create or replace view ops_database as
select
  pg_database_size(current_database())::float8 as size_bytes,
  (select count(*) from pg_stat_activity where datname = current_database())::float8 as connections,
  current_setting('max_connections')::float8 as max_connections,
  ops_oldest_transaction_seconds() as oldest_transaction_seconds,
  (select count(*) from pg_locks where not granted)::float8 as waiting_locks,
  coalesce(d.deadlocks, 0)::float8 as deadlocks_total,
  age(db.datfrozenxid)::float8 as transaction_id_age,
  case when coalesce(d.blks_hit + d.blks_read, 0) = 0 then 1 else d.blks_hit::float8 / (d.blks_hit + d.blks_read) end as cache_hit_ratio
from pg_database db
left join pg_stat_database d on d.datid = db.oid
where db.datname = current_database();
revoke all on beta_codes from academy_app;
revoke insert, update, delete on organisation_plans from academy_app;

alter table organisation_plans enable row level security;
create policy tenant_isolation on organisation_plans
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table organisation_subscriptions enable row level security;
create policy tenant_isolation on organisation_subscriptions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table organisation_subscription_addons enable row level security;
create policy tenant_isolation on organisation_subscription_addons
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
