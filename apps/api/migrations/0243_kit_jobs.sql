
create table kit_jobs (
  id           uuid primary key default gen_random_uuid(),
  topic_id     uuid not null references kit_topics (id) on delete cascade,
  block_id     uuid not null references kit_blocks (id) on delete cascade,
  version_id   uuid references kit_block_versions (id) on delete set null,
  kind         text not null check (kind in ('write', 'check')),
  status       text not null default 'queued' check (status in ('queued', 'running', 'waiting', 'done', 'failed', 'cancelled')),
  stage        text,
  state        jsonb not null default '{}',
  models       jsonb not null default '{}',
  log          jsonb not null default '[]' check (jsonb_typeof(log) = 'array'),
  cost_eur     numeric(10, 4) not null default 0,
  cost_cap_eur numeric(10, 2) not null,
  error        text,
  attempts     int not null default 0,
  run_after    timestamptz not null default now(),
  locked_until timestamptz,
  created_by   uuid references accounts (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index kit_jobs_due on kit_jobs (run_after) where status in ('queued', 'running');
create index kit_jobs_topic on kit_jobs (topic_id, created_at desc);
