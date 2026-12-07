
create table live_notes (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  session_id  uuid not null references live_sessions (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  doc         jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (session_id, user_id)
);
create index live_notes_user_idx on live_notes (tenant_id, user_id);
alter table live_notes enable row level security;
create policy tenant_isolation on live_notes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_notes to academy_app;
