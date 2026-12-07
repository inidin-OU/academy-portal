
alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl'));

create table translation_cache (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  hash        text not null,
  text        text not null,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, hash)
);
alter table translation_cache enable row level security;
create policy tenant_isolation on translation_cache
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on translation_cache to academy_app;
