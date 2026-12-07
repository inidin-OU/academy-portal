do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'academy_app') then
    create role academy_app nologin;
  end if;
end $$;
grant academy_app to current_user;
grant usage on schema public to academy_app;

create table tenants (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table users (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  email       text not null check (email = lower(email)),
  name        text not null,
  role        text not null check (role in ('owner', 'admin', 'instructor', 'learner')),
  created_at  timestamptz not null default now(),
  unique (tenant_id, email)
);

create table courses (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  slug          text not null,
  title         text not null,
  summary       text not null default '',
  status        text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by    uuid not null references users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz,
  unique (tenant_id, slug)
);
create index courses_tenant_status_idx on courses (tenant_id, status);

create table course_modules (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  title       text not null,
  position    int  not null,
  created_at  timestamptz not null default now(),
  unique (course_id, position)
);

create table learning_objects (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references tenants (id) on delete cascade,
  module_id         uuid not null references course_modules (id) on delete cascade,
  type              text not null check (type in ('video', 'reading', 'quiz', 'lab', 'scorm', 'live_recording')),
  title             text not null,
  position          int  not null,
  duration_seconds  int  not null default 0 check (duration_seconds >= 0),
  skill_tags        text[] not null default '{}',
  content           jsonb not null default '{}',
  created_at        timestamptz not null default now(),
  unique (module_id, position)
);
create table outbox (
  seq           bigint generated always as identity primary key,
  id            uuid not null unique,
  tenant_id     uuid not null,
  type          text not null,
  topic         text not null,
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index outbox_unpublished_idx on outbox (seq) where published_at is null;
do $$
declare t text;
begin
  foreach t in array array['users', 'courses', 'course_modules', 'learning_objects'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
alter table tenants enable row level security;
create policy tenant_isolation on tenants
  using (id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on tenants to academy_app;
grant insert on outbox to academy_app;
grant usage on sequence outbox_seq_seq to academy_app;
