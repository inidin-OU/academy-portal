
create table live_session_files (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  session_id   uuid not null references live_sessions (id) on delete cascade,
  uploaded_by  uuid references users (id) on delete set null,
  name         text not null,
  size_bytes   bigint not null,
  storage_key  text not null,
  created_at   timestamptz not null default now()
);
create index live_session_files_session_idx on live_session_files (session_id, created_at);
alter table live_session_files enable row level security;
create policy tenant_isolation on live_session_files
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_session_files to academy_app;

alter table live_chat_messages add column file_id uuid references live_session_files (id) on delete set null;
alter table live_sessions add column participant_uploads boolean not null default false;
