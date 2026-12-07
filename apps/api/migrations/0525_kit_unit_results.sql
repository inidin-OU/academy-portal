-- deploy: expand (ADR 0505)
create table if not exists kit_unit_results (
  id          uuid primary key default gen_random_uuid(),
  version_id  uuid not null references kit_block_versions (id) on delete cascade,
  unit_key    text not null,
  check_kind  text not null,
  status      text not null check (status in ('passed', 'failed', 'cannot_check', 'unchecked')),
  problem     text not null default '',
  reason      text not null default '',
  fix         text not null default '',
  criterion   text not null default '',
  fingerprint text not null,
  round       integer not null,
  by_model    jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists kit_unit_results_version on kit_unit_results (version_id, check_kind, unit_key, created_at desc);
