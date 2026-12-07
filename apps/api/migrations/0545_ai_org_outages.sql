-- deploy: expand (a new table of the organisation's own; nothing reads it before this release; ADR 0551)
create table ai_org_outages (
  id         bigint generated always as identity primary key,
  tenant_id  uuid not null references tenants (id) on delete cascade,
  minute     timestamptz not null,
  kind       text not null check (kind in ('chat', 'json', 'transcription', 'speech', 'pronunciation')),
  purpose    text not null check (purpose ~ '^[a-z][a-z0-9_.]{0,63}$'),
  chain_key  text not null check (chain_key ~ '^[0-9a-f]{32}$'),
  links      jsonb not null check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) between 1 and 10
                                   and octet_length(links::text) <= 8000),
  count      integer not null default 1 check (count >= 1),
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  unique (tenant_id, minute, chain_key)
);
create index ai_org_outages_tenant_last_idx on ai_org_outages (tenant_id, last_at desc);

alter table ai_org_outages enable row level security;
create policy tenant_isolation on ai_org_outages
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on ai_org_outages to academy_app;
