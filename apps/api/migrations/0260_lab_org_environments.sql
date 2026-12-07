create table lab_org_environment_settings (
  tenant_id   uuid primary key references tenants (id) on delete cascade,
  blocks      text[],
  resources   text[],
  updated_by  uuid references users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table lab_class_tasks add column environment_version_id uuid references lab_environment_versions (id);
