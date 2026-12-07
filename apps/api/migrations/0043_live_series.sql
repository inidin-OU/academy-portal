
create table live_series (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table live_series enable row level security;
create policy tenant_isolation on live_series
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_series to academy_app;

alter table live_sessions add column series_id uuid references live_series (id) on delete set null;
alter table live_sessions add column series_index integer;
create index live_sessions_series_idx on live_sessions (series_id, scheduled_start) where series_id is not null;
