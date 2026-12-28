create table if not exists platform.ops_events (
  fingerprint  text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  component    text not null check (component ~ '^[a-z][a-z0-9-]{1,39}$'),
  level        text not null check (level in ('warn', 'error', 'fatal')),
  code         text check (code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  frame        text check (char_length(frame) <= 300),
  count        bigint not null default 0 check (count >= 0),
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  state        text not null default 'new' check (state in ('new', 'known', 'resolved')),
  state_by     uuid,
  state_at     timestamptz,
  msg          text check (char_length(msg) <= 1000),
  stack        text check (char_length(stack) <= 8000),
  host         text check (host ~ '^[A-Za-z0-9.-]{1,253}$'),
  request_id   text check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$'),
  job_kind     text check (job_kind ~ '^[a-z][a-z0-9_.-]{0,39}$'),
  job_id       text check (job_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  tenant_id    uuid,
  reduced_at   timestamptz
);
create index if not exists ops_events_last_seen_idx on platform.ops_events (last_seen desc);

create table if not exists platform.ops_event_samples (
  id           bigint generated always as identity primary key,
  fingerprint  text not null references platform.ops_events on delete cascade,
  at           timestamptz not null default now(),
  level        text not null check (level in ('warn', 'error', 'fatal')),
  count        integer not null default 1 check (count >= 1),
  msg          text check (char_length(msg) <= 1000),
  stack        text check (char_length(stack) <= 8000),
  host         text check (host ~ '^[A-Za-z0-9.-]{1,253}$'),
  request_id   text check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$'),
  job_kind     text check (job_kind ~ '^[a-z][a-z0-9_.-]{0,39}$'),
  job_id       text check (job_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  tenant_id    uuid
);
create index if not exists ops_event_samples_kind_idx on platform.ops_event_samples (fingerprint, id desc);
create index if not exists ops_event_samples_request_idx on platform.ops_event_samples (request_id) where request_id is not null;
create index if not exists ops_event_samples_job_idx on platform.ops_event_samples (job_id) where job_id is not null;
create index if not exists ops_event_samples_at_idx on platform.ops_event_samples (at);

create table if not exists platform.ops_event_tenants (
  fingerprint  text not null references platform.ops_events on delete cascade,
  tenant_id    uuid not null,
  count        bigint not null default 0 check (count >= 0),
  last_seen    timestamptz not null default now(),
  primary key (fingerprint, tenant_id)
);
create index if not exists ops_event_tenants_tenant_idx on platform.ops_event_tenants (tenant_id);
create or replace function platform.ops_event_fits(e jsonb) returns boolean
  language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_typeof(e) = 'object'
    and jsonb_typeof(e -> 'fingerprint') = 'string' and (e ->> 'fingerprint') ~ '^[0-9a-f]{64}$'
    and jsonb_typeof(e -> 'component') = 'string' and (e ->> 'component') ~ '^[a-z][a-z0-9-]{1,39}$'
    and (e ->> 'level') in ('warn', 'error', 'fatal')
    and (e -> 'code' is null or jsonb_typeof(e -> 'code') = 'null' or (e ->> 'code') ~ '^[A-Za-z0-9_.:-]{1,64}$')
    and (e -> 'frame' is null or jsonb_typeof(e -> 'frame') = 'null' or char_length(e ->> 'frame') <= 300)
    and jsonb_typeof(e -> 'msg') = 'string' and char_length(e ->> 'msg') <= 1000
    and (e -> 'stack' is null or jsonb_typeof(e -> 'stack') = 'null' or char_length(e ->> 'stack') <= 8000)
    and (e -> 'host' is null or jsonb_typeof(e -> 'host') = 'null' or (e ->> 'host') ~ '^[A-Za-z0-9.-]{1,253}$')
    and (e -> 'requestId' is null or jsonb_typeof(e -> 'requestId') = 'null'
      or (e ->> 'requestId') ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$')
    and (e -> 'job' is null or jsonb_typeof(e -> 'job') = 'null' or (jsonb_typeof(e -> 'job') = 'object'
      and (e -> 'job' ->> 'kind') ~ '^[a-z][a-z0-9_.-]{0,39}$' and (e -> 'job' ->> 'id') ~ '^[A-Za-z0-9_.:-]{1,64}$'))
    and (e -> 'tenant' is null or jsonb_typeof(e -> 'tenant') = 'null'
      or (e ->> 'tenant') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    and (e -> 'tenants' is null or (jsonb_typeof(e -> 'tenants') = 'array' and jsonb_array_length(e -> 'tenants') <= 50
      and not exists (select from jsonb_array_elements(e -> 'tenants') t where jsonb_typeof(t) <> 'string'
        or (t #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))
    and (e -> 'count' is null or (jsonb_typeof(e -> 'count') = 'number' and (e ->> 'count') ~ '^[0-9]{1,7}$'
      and (e ->> 'count')::integer between 1 and 1000000))
    and (e -> 'at' is null or (jsonb_typeof(e -> 'at') = 'string'
      and (e ->> 'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$')), false)
$$;
revoke all on function platform.ops_event_fits(jsonb) from public;
create or replace function platform.ops_event_keep(e jsonb) returns void
  language plpgsql set search_path = pg_catalog, platform as $$
declare
  fp text := e ->> 'fingerprint';
  n integer := coalesce((e ->> 'count')::integer, 1);
  seen timestamptz := least(now(), greatest(now() - interval '1 day', coalesce((e ->> 'at')::timestamptz, now())));
  t text;
begin
  insert into ops_events as o (fingerprint, component, level, code, frame, count, first_seen, last_seen, msg, stack, host,
    request_id, job_kind, job_id, tenant_id)
  values (fp, e ->> 'component', e ->> 'level', e ->> 'code', e ->> 'frame', n, seen, seen, e ->> 'msg', e ->> 'stack',
    e ->> 'host', e ->> 'requestId', e -> 'job' ->> 'kind', e -> 'job' ->> 'id', (e ->> 'tenant')::uuid)
  on conflict (fingerprint) do update set
    count = o.count + excluded.count,
    last_seen = greatest(o.last_seen, excluded.last_seen),
    level = case when array_position(array['warn', 'error', 'fatal'], excluded.level)
      > array_position(array['warn', 'error', 'fatal'], o.level) then excluded.level else o.level end,
    msg = excluded.msg, stack = excluded.stack, host = excluded.host, request_id = excluded.request_id,
    job_kind = excluded.job_kind, job_id = excluded.job_id, tenant_id = excluded.tenant_id, reduced_at = null,
    state = case when o.state = 'resolved' then 'new' else o.state end,
    state_by = case when o.state = 'resolved' then null else o.state_by end,
    state_at = case when o.state = 'resolved' then now() else o.state_at end;
  insert into ops_event_samples (fingerprint, at, level, count, msg, stack, host, request_id, job_kind, job_id, tenant_id)
  values (fp, seen, e ->> 'level', n, e ->> 'msg', e ->> 'stack', e ->> 'host', e ->> 'requestId', e -> 'job' ->> 'kind',
    e -> 'job' ->> 'id', (e ->> 'tenant')::uuid);
  delete from ops_event_samples s where s.fingerprint = fp
    and s.id < (select min(x.id) from (select id from ops_event_samples where fingerprint = fp order by id desc limit 20) x);
  for t in select distinct lower(x) from (
      select jsonb_array_elements_text(coalesce(e -> 'tenants', '[]'::jsonb)) x
      union all select e ->> 'tenant' where e ->> 'tenant' is not null) y loop
    insert into ops_event_tenants as k (fingerprint, tenant_id, count, last_seen) values (fp, t::uuid, n, seen)
    on conflict (fingerprint, tenant_id) do update set count = k.count + excluded.count,
      last_seen = greatest(k.last_seen, excluded.last_seen);
  end loop;
end $$;
revoke all on function platform.ops_event_keep(jsonb) from public;
create or replace function platform.ops_event_report(p_events jsonb) returns integer
  language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  e jsonb;
  kept integer := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200
    or octet_length(p_events::text) > 2000000 then
    return 0;
  end if;
  for e in select x from jsonb_array_elements(p_events) x loop
    continue when not ops_event_fits(e);
    perform ops_event_keep(e);
    kept := kept + 1;
  end loop;
  return kept;
end $$;
revoke all on function platform.ops_event_report(jsonb) from public;
create or replace function platform.ops_events_sweep(p_days integer) returns integer
  language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  n integer;
begin
  if p_days is null or p_days < 1 then
    return 0;
  end if;
  delete from ops_event_samples where at < now() - make_interval(days => p_days);
  delete from ops_event_tenants where last_seen < now() - make_interval(days => p_days);
  update ops_events set msg = null, stack = null, host = null, request_id = null, job_kind = null, job_id = null,
    tenant_id = null, state_by = null, reduced_at = now()
  where last_seen < now() - make_interval(days => p_days) and reduced_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function platform.ops_events_sweep(integer) from public;
