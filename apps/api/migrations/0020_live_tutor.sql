
create table course_live_tutors (
  course_id            uuid primary key references courses (id) on delete cascade,
  tenant_id            uuid not null references tenants (id) on delete cascade,
  enabled              boolean not null default false,
  avatar_id            text not null,
  voice_id             text,
  language             text not null default 'en',
  max_session_minutes  int not null default 10 check (max_session_minutes between 1 and 30),
  daily_minutes        int not null default 30 check (daily_minutes between 1 and 240),
  context_id           text,
  context_hash         text,
  context_error        text,
  updated_by           uuid references users (id) on delete set null,
  updated_at           timestamptz not null default now()
);
alter table course_live_tutors enable row level security;
create policy tenant_isolation on course_live_tutors
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on course_live_tutors to academy_app;

create table live_tutor_sessions (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references tenants (id) on delete cascade,
  course_id            uuid not null references courses (id) on delete cascade,
  user_id              uuid not null references users (id) on delete cascade,
  external_id          text not null,
  max_seconds          int not null,
  started_at           timestamptz not null default now(),
  ended_at             timestamptz,
  seconds              int
);
create index live_tutor_sessions_user_idx on live_tutor_sessions (tenant_id, user_id, started_at desc);
alter table live_tutor_sessions enable row level security;
create policy tenant_isolation on live_tutor_sessions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_tutor_sessions to academy_app;
