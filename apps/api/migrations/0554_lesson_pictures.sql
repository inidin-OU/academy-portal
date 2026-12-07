-- deploy: expand (ADR 0562)

create table lesson_pictures (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  course_id          uuid not null references courses (id) on delete cascade,
  storage_key        text not null unique check (storage_key ~ '^lesson-pictures/[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_-]{16}\.(png|jpg)$'),
  size_bytes         bigint not null check (size_bytes > 0),
  width              integer not null check (width > 0),
  height             integer not null check (height > 0),
  source             text not null check (source in ('upload', 'knowledge', 'copy')),
  ai_generated       boolean not null default false,
  uploaded_by        uuid references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  unreferenced_since timestamptz
);
create index lesson_pictures_course_idx on lesson_pictures (course_id, created_at);
create index lesson_pictures_tenant_idx on lesson_pictures (tenant_id);
alter table lesson_pictures enable row level security;
create policy tenant_isolation on lesson_pictures
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lesson_pictures to academy_app;
