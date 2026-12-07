alter table lab_projects add column environment_version_id uuid references lab_environment_versions (id);

create table lab_sessions (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid references tenants (id) on delete cascade,
  project_id      uuid not null references lab_projects (id) on delete cascade,
  user_id         uuid references users (id) on delete cascade,
  account_id      uuid references accounts (id) on delete cascade,
  node_id         uuid references lab_nodes (id) on delete set null,
  image           text not null,
  spec            jsonb not null,
  status          text not null default 'starting' check (status in ('starting', 'running', 'stopping', 'stopped', 'failed')),
  started_at      timestamptz not null default now(),
  last_active_at  timestamptz not null default now(),
  stopped_at      timestamptz,
  stop_reason     text,
  error           text,
  check ((user_id is null) <> (account_id is null))
);
create unique index lab_sessions_one_per_project on lab_sessions (project_id) where status in ('starting', 'running', 'stopping');
create index lab_sessions_active on lab_sessions (last_active_at) where status in ('starting', 'running', 'stopping');

alter table lab_sessions enable row level security;
create policy tenant_isolation on lab_sessions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lab_sessions to academy_app;
grant select on lab_environments, lab_environment_versions, lab_environment_images to academy_app;
