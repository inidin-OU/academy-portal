-- deploy: expand (ADR 0557)
create table lab_workplace_check_runs (
  id           bigint generated always as identity primary key,
  tenant_id    uuid references tenants (id) on delete cascade,
  project_id   uuid not null references lab_projects (id) on delete cascade,
  session_id   uuid references lab_sessions (id) on delete set null,
  trigger      text not null check (trigger in ('class', 'learner', 'milestone')),
  user_id      uuid references users (id) on delete set null,
  account_id   uuid references accounts (id) on delete set null,
  milestone_key text check (length(milestone_key) <= 40),
  scenario     text not null default '' check (length(scenario) <= 200),
  ok           boolean not null,
  error        text check (length(error) <= 300),
  passed       int not null default 0,
  total        int not null default 0,
  results      jsonb not null default '[]',
  created_at   timestamptz not null default now()
);
create index lab_workplace_check_runs_project_idx on lab_workplace_check_runs (project_id, id desc);
create index lab_workplace_check_runs_session_idx on lab_workplace_check_runs (session_id) where session_id is not null;

alter table lab_workplace_check_runs enable row level security;
create policy tenant_isolation on lab_workplace_check_runs
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, delete on lab_workplace_check_runs to academy_app;
create table lab_workplace_queued_events (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  project_id   uuid not null references lab_projects (id) on delete cascade,
  class_id     uuid not null references classes (id) on delete cascade,
  name         text not null check (name ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  title        text not null default '' check (length(title) <= 200),
  queued_by    uuid references users (id) on delete set null,
  status       text not null default 'queued'
    check (status in ('queued', 'fired', 'failed', 'dropped', 'expired', 'cancelled')),
  reason       text check (length(reason) <= 300),
  session_id   uuid references lab_sessions (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  done_at      timestamptz
);
create unique index lab_workplace_queued_events_once on lab_workplace_queued_events (project_id, name) where status = 'queued';
create index lab_workplace_queued_events_project_idx on lab_workplace_queued_events (project_id, created_at desc);
create index lab_workplace_queued_events_class_idx on lab_workplace_queued_events (class_id) where status = 'queued';

alter table lab_workplace_queued_events enable row level security;
create policy tenant_isolation on lab_workplace_queued_events
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lab_workplace_queued_events to academy_app;
