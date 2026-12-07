do $$
begin
  if to_regclass('platform.ai_outages') is null then
    create table platform.ai_outages (
      id         bigint generated always as identity primary key,
      minute     timestamptz not null,
      kind       text not null check (kind in ('chat', 'json', 'transcription', 'speech', 'pronunciation')),
      purpose    text not null check (purpose ~ '^[a-z][a-z0-9_.]{0,63}$'),
      chain_key  text not null check (chain_key ~ '^[0-9a-f]{32}$'),
      links      jsonb not null check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) between 1 and 10),
      count      integer not null default 1 check (count >= 1),
      first_at   timestamptz not null default now(),
      last_at    timestamptz not null default now(),
      unique (minute, chain_key)
    );
    create index ai_outages_last_at_idx on platform.ai_outages (last_at desc);
  end if;
end $$;
create or replace function platform.ai_outage_report_portal(p_kind text, p_purpose text, p_links jsonb) returns boolean
  language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  n integer;
  k text;
begin
  if p_kind is null or p_kind not in ('chat', 'json', 'transcription', 'speech', 'pronunciation') then
    return false;
  end if;
  if p_purpose is null or p_purpose !~ '^[a-z][a-z0-9_.]{0,63}$' then
    return false;
  end if;
  if p_links is null or jsonb_typeof(p_links) <> 'array' or octet_length(p_links::text) > 8000 then
    return false;
  end if;
  n := jsonb_array_length(p_links);
  if n < 1 or n > 10 then
    return false;
  end if;
  if exists (
    select from jsonb_array_elements(p_links) e
     where not coalesce(case when jsonb_typeof(e) <> 'object' then false else
             (select count(*) from jsonb_object_keys(e)) = 5
             and jsonb_typeof(e -> 'modelId') = 'string'
             and (e ->> 'modelId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and jsonb_typeof(e -> 'connectionId') = 'string'
             and (e ->> 'connectionId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and jsonb_typeof(e -> 'vendor') = 'string' and (e ->> 'vendor') ~ '^[a-z][a-z0-9_-]{0,31}$'
             and jsonb_typeof(e -> 'model') = 'string' and (e ->> 'model') ~ '^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$'
             and jsonb_typeof(e -> 'code') = 'string' and (e ->> 'code') ~ '^[a-z][a-z0-9_]{0,31}(:[a-z_]{1,32})?$'
           end, false)
  ) then
    return false;
  end if;
  k := md5(p_kind || '|' || p_purpose || '|' || (
    select string_agg((e ->> 'modelId') || ':' || (e ->> 'code'), ',' order by i)
      from jsonb_array_elements(p_links) with ordinality x(e, i)));
  insert into platform.ai_outages (minute, kind, purpose, chain_key, links)
  values (date_trunc('minute', now()), p_kind, p_purpose, k, p_links)
  on conflict (minute, chain_key) do update set count = ai_outages.count + 1, last_at = now();
  return true;
end $$;
revoke all on function platform.ai_outage_report_portal(text, text, jsonb) from public;
