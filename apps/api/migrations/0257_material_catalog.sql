create table material_catalog_entries (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  name             text not null check (length(name) between 1 and 200),
  unit             text not null default '' check (length(unit) <= 40),
  unit_price_cents integer check (unit_price_cents between 0 and 10000000),
  note             text not null default '' check (length(note) <= 500),
  category         text not null default 'other' check (category in ('paper', 'writing', 'painting', 'crafting', 'modelling', 'textile', 'office', 'tech', 'safety', 'other')),
  archived         boolean not null default false,
  created_by       uuid references users (id) on delete set null,
  updated_at       timestamptz not null default now()
);
create unique index material_catalog_entries_name_idx on material_catalog_entries (tenant_id, lower(btrim(name)));
alter table material_catalog_entries enable row level security;
create policy tenant_isolation on material_catalog_entries
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on material_catalog_entries to academy_app;

create table material_catalog_settings (
  tenant_id  uuid primary key references tenants (id) on delete cascade,
  free_input boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table material_catalog_settings enable row level security;
create policy tenant_isolation on material_catalog_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on material_catalog_settings to academy_app;
