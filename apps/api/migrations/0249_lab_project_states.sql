create table lab_project_states (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  project_id   uuid not null references lab_projects (id) on delete cascade,
  kind         text not null check (kind in ('latest', 'milestone')),
  label        text,
  bytes        bigint not null,
  storage_key  text not null,
  wrapped_key  bytea not null,
  iv           bytea not null,
  tag          bytea not null,
  created_at   timestamptz not null default now()
);
create unique index lab_project_states_latest on lab_project_states (project_id) where kind = 'latest';

alter table lab_project_states enable row level security;
create policy tenant_isolation on lab_project_states
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lab_project_states to academy_app;
