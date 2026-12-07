
create table course_files (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  course_id    uuid not null references courses (id) on delete cascade,
  name         text not null check (length(name) between 1 and 200),
  size_bytes   bigint not null,
  storage_key  text not null,
  uploaded_by  uuid references users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index course_files_course_idx on course_files (course_id, created_at);
alter table course_files enable row level security;
create policy tenant_isolation on course_files
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on course_files to academy_app;
