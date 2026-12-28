create table if not exists platform.mail_log (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  app           text not null check (app in ('portal', 'console', 'site')),
  kind          text not null check (kind ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  domain        text check (domain ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$'),
  tenant_id     uuid,
  route         text not null check (route in ('smtp', 'm365', 'none')),
  result        text not null check (result in ('sent', 'deferred', 'failed')),
  code          text check (code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  error         text check (char_length(error) <= 300 and error !~ '[^\s<>@"]+@[^\s<>@"]+'),
  message_hash  text check (message_hash ~ '^[0-9a-f]{64}$')
);
create index if not exists mail_log_at_idx on platform.mail_log (at desc);
create index if not exists mail_log_tenant_idx on platform.mail_log (tenant_id, at desc) where tenant_id is not null;
create index if not exists mail_log_domain_idx on platform.mail_log (domain, at desc);
create or replace function platform.mail_log_keep(p_app text, e jsonb) returns boolean
  language plpgsql set search_path = pg_catalog, platform as $$
declare
  v_kind text := e ->> 'kind';
  v_domain text := nullif(lower(e ->> 'domain'), '');
  v_route text := e ->> 'route';
  v_result text := e ->> 'result';
  v_code text := e ->> 'code';
  v_error text := left(regexp_replace(coalesce(e ->> 'error', ''), '[\r\n]+', ' ', 'g'), 300);
  v_tenant uuid;
  v_event jsonb;
begin
  if e is null or jsonb_typeof(e) <> 'object' or p_app not in ('portal', 'console', 'site')
    or coalesce(v_kind, '') !~ '^[a-z][a-z0-9_.-]{0,63}$'
    or (v_domain is not null and v_domain !~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$')
    or coalesce(v_route, '') not in ('smtp', 'm365', 'none')
    or coalesce(v_result, '') not in ('sent', 'deferred', 'failed')
    or (v_code is not null and v_code !~ '^[A-Za-z0-9_.:-]{1,64}$')
    or v_error ~ '[^\s<>@"]+@[^\s<>@"]+'
    or (e ->> 'messageHash' is not null and (e ->> 'messageHash') !~ '^[0-9a-f]{64}$')
    or (e ->> 'tenant' is not null
      and (e ->> 'tenant') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    return false;
  end if;
  v_tenant := (e ->> 'tenant')::uuid;
  insert into mail_log (app, kind, domain, tenant_id, route, result, code, error, message_hash)
  values (p_app, v_kind, v_domain, v_tenant, v_route, v_result, v_code, nullif(v_error, ''), e ->> 'messageHash');
  if v_result <> 'sent' then
    v_event := jsonb_build_object(
      'fingerprint', encode(sha256(convert_to(concat_ws('|', 'mail', p_app, v_result, v_kind, v_code), 'UTF8')), 'hex'),
      'component', p_app || '-mail',
      'level', case when v_result = 'failed' then 'error' else 'warn' end,
      'code', v_code,
      'msg', left(format('mail %s: %s via %s%s', v_result, v_kind, v_route, coalesce(': ' || nullif(v_error, ''), '')), 1000),
      'host', case when (e ->> 'host') ~ '^[A-Za-z0-9.-]{1,253}$' then e ->> 'host' end,
      'requestId', case when (e ->> 'requestId') ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$' then e ->> 'requestId' end,
      'tenant', v_tenant);
    perform ops_event_report(jsonb_build_array(jsonb_strip_nulls(v_event)));
  end if;
  return true;
end $$;
revoke all on function platform.mail_log_keep(text, jsonb) from public;
create or replace function platform.mail_log_portal(p_entry jsonb) returns boolean
  language sql security definer set search_path = pg_catalog, platform as $$ select platform.mail_log_keep('portal', p_entry) $$;
create or replace function platform.mail_log_site(p_entry jsonb) returns boolean
  language sql security definer set search_path = pg_catalog, platform as $$ select platform.mail_log_keep('site', p_entry) $$;
create or replace function platform.mail_log_console(p_entry jsonb) returns boolean
  language sql security definer set search_path = pg_catalog, platform as $$ select platform.mail_log_keep('console', p_entry) $$;
revoke all on function platform.mail_log_portal(jsonb) from public;
revoke all on function platform.mail_log_site(jsonb) from public;
revoke all on function platform.mail_log_console(jsonb) from public;
create or replace function platform.mail_log_sweep(p_days integer) returns integer
  language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  n integer;
begin
  if p_days is null or p_days < 1 then
    return 0;
  end if;
  delete from mail_log where at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function platform.mail_log_sweep(integer) from public;
