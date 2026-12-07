
create table slide_designs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  name        text not null check (length(name) between 1 and 100),
  design      jsonb not null,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index slide_designs_tenant_idx on slide_designs (tenant_id, name);
alter table slide_designs enable row level security;
create policy tenant_isolation on slide_designs
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on slide_designs to academy_app;
