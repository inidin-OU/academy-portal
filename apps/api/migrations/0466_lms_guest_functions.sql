-- deploy: expand
create table lms_guest_functions (
  course_id   uuid primary key references courses (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  tutor       boolean not null default false,
  read_aloud  boolean not null default false,
  updated_by  uuid references users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index lms_guest_functions_tenant_idx on lms_guest_functions (tenant_id);
alter table lms_guest_functions enable row level security;
create policy tenant_isolation on lms_guest_functions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lms_guest_functions to academy_app;
