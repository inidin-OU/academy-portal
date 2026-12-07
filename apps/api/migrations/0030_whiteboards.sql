
create table whiteboards (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  title       text not null check (length(title) between 1 and 200),
  scene       jsonb not null default '{"elements": [], "appState": {}, "files": {}}',
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index whiteboards_tenant_idx on whiteboards (tenant_id, updated_at desc);
alter table whiteboards enable row level security;
create policy tenant_isolation on whiteboards
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on whiteboards to academy_app;
