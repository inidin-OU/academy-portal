
create table lab_class_tasks (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  class_id     uuid not null references classes (id) on delete cascade,
  title        text not null check (length(title) between 1 and 200),
  instructions text not null default '' check (length(instructions) <= 20000),
  language     text not null check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell')),
  starter      jsonb not null default '{}',
  tests        text not null default '' check (length(tests) <= 50000),
  io_tests     jsonb not null default '[]',
  timeout_ms   int not null default 5000 check (timeout_ms between 500 and 30000),
  review       text not null default 'trainer' check (review in ('auto', 'trainer', 'both')),
  due_at       timestamptz,
  created_by   uuid references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  archived_at  timestamptz
);
create index lab_class_tasks_class_idx on lab_class_tasks (class_id, created_at) where archived_at is null;

create table lab_projects (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  owner_id    uuid not null references users (id) on delete cascade,
  title       text not null check (length(title) between 1 and 200),
  language    text not null check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell')),
  files       jsonb not null default '{}',
  revision    int not null default 1,
  task_id     uuid references lab_class_tasks (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index lab_projects_owner_idx on lab_projects (owner_id, updated_at desc);
create unique index lab_projects_task_owner_idx on lab_projects (task_id, owner_id) where task_id is not null;

create table lab_project_versions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  project_id  uuid not null references lab_projects (id) on delete cascade,
  files       jsonb not null,
  label       text not null default '' check (length(label) <= 200),
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index lab_project_versions_project_idx on lab_project_versions (project_id, created_at desc);
alter table lab_runs add column files jsonb;
alter table lab_runs add column entry text check (entry ~ '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$');
alter table lab_runs add column project_id uuid references lab_projects (id) on delete set null;
alter table lab_runs add column task_id uuid references lab_class_tasks (id) on delete cascade;

create table lab_task_submissions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  task_id       uuid not null references lab_class_tasks (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  project_id    uuid references lab_projects (id) on delete set null,
  version_id    uuid references lab_project_versions (id) on delete set null,
  attempt       int not null,
  run_id        uuid references lab_runs (id) on delete set null,
  auto_score    real,
  auto_passed   boolean,
  status        text not null default 'submitted' check (status in ('submitted', 'passed', 'failed', 'returned')),
  feedback      text not null default '' check (length(feedback) <= 20000),
  graded_by     uuid references users (id) on delete set null,
  graded_at     timestamptz,
  submitted_at  timestamptz not null default now(),
  unique (task_id, user_id, attempt)
);
create index lab_task_submissions_run_idx on lab_task_submissions (run_id) where run_id is not null;

do $$
declare t text;
begin
  foreach t in array array['lab_class_tasks', 'lab_projects', 'lab_project_versions', 'lab_task_submissions'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
