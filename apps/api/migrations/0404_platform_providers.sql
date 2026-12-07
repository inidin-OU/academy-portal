
create table platform_providers (
  id                 uuid primary key default gen_random_uuid(),
  position           int not null default 0,
  name               text not null check (length(name) between 1 and 120),
  legal_name         text not null check (length(legal_name) between 1 and 200),
  address            text check (length(address) <= 300),
  country            text check (country ~ '^[A-Z]{2}$'),
  area               text not null check (area in ('hosting', 'email', 'lab', 'ai_language', 'speech', 'avatar', 'ai_pictures',
                       'stock_pictures', 'translation', 'videos', 'payments', 'website_assistant', 'statistics', 'sign_in', 'other')),
  purpose            jsonb not null default '{}' check (jsonb_typeof(purpose) = 'object'),
  transfer           text not null default 'eea' check (transfer in ('eea', 'adequacy', 'dpf', 'scc', 'dpf_scc')),
  retention_days     int check (retention_days >= 0),
  no_training        boolean not null default false,
  privacy_url        text check (privacy_url ~ '^https://' and length(privacy_url) <= 500),
  in_privacy         boolean not null default true,
  active             boolean not null default true,
  dpa_sub_processor  boolean not null default false,
  dpa_service        text check (length(dpa_service) <= 300),
  dpa_location       text check (length(dpa_location) <= 300),
  dpa_when           text check (length(dpa_when) <= 300),
  dpa_since          date,
  note               text check (length(note) <= 1000),
  updated_by         uuid references accounts (id) on delete set null,
  updated_at         timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  check (not dpa_sub_processor or (dpa_service is not null and dpa_location is not null))
);
create index platform_providers_area_idx on platform_providers (area, position);
grant select on platform_providers to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on platform_providers to academy_admin_core;
  end if;
end $$;
do $$
declare
  subs jsonb;
begin
  select dpa_sub_processors into subs from platform_operator where id;
  if subs is null or jsonb_typeof(subs) <> 'array' or jsonb_array_length(subs) = 0 then
    return;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(subs) as t(e)
    cross join lateral (select strpos(t.e->>'name', ', ') as cut) c
    cross join lateral (select case when c.cut > 0 then left(t.e->>'name', c.cut - 1) else t.e->>'name' end as legal_name,
                               case when c.cut > 0 then substr(t.e->>'name', c.cut + 2) end as address) b
    where jsonb_typeof(t.e) is distinct from 'object'
       or jsonb_typeof(t.e->'name') is distinct from 'string'
       or jsonb_typeof(t.e->'service') is distinct from 'string'
       or jsonb_typeof(t.e->'location') is distinct from 'string'
       or coalesce(jsonb_typeof(t.e->'when'), 'null') not in ('string', 'null')
       or length(b.legal_name) not between 1 and 200
       or b.address = ''
       or length(b.address) > 300
       or length(t.e->>'service') > 300
       or length(t.e->>'location') > 300
       or length(t.e->>'when') > 300
       or b.legal_name || coalesce(', ' || b.address, '') <> t.e->>'name'
  ) then
    raise notice 'platform_operator.dpa_sub_processors not copied into platform_providers: an entry does not fit';
    return;
  end if;

  insert into platform_providers (position, name, legal_name, address, area, transfer, in_privacy, dpa_sub_processor, dpa_service, dpa_location, dpa_when)
  select (t.i - 1)::int, left(b.legal_name, 120), b.legal_name, b.address, 'other', 'eea', false, true,
         t.e->>'service', t.e->>'location', nullif(t.e->>'when', '')
  from jsonb_array_elements(subs) with ordinality as t(e, i)
  cross join lateral (select strpos(t.e->>'name', ', ') as cut) c
  cross join lateral (select case when c.cut > 0 then left(t.e->>'name', c.cut - 1) else t.e->>'name' end as legal_name,
                             case when c.cut > 0 then substr(t.e->>'name', c.cut + 2) end as address) b
  order by t.i;
end $$;
