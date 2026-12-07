alter table lab_project_milestones add column reference jsonb;

create table lab_playthroughs (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references lab_projects (id) on delete cascade,
  run_project_id   uuid references lab_projects (id) on delete set null,
  kind             text not null check (kind in ('control', 'agent')),
  status           text not null default 'queued' check (status in ('queued', 'running', 'waiting', 'passed', 'failed', 'cancelled')),
  wait_reason      text,
  attempts         int not null default 3 check (attempts between 1 and 5),
  cost_eur         numeric(10, 4) not null default 0,
  cost_cap_eur     numeric(10, 2) not null default 2,
  milestones       jsonb not null default '[]',
  log              jsonb not null default '[]',
  error            text,
  created_by       uuid references accounts (id) on delete set null,
  locked_until     timestamptz,
  created_at       timestamptz not null default now(),
  started_at       timestamptz,
  finished_at      timestamptz
);
create index lab_playthroughs_project_idx on lab_playthroughs (project_id, created_at desc);
create index lab_playthroughs_due_idx on lab_playthroughs (status) where status in ('queued', 'running');
