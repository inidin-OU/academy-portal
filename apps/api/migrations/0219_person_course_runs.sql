
alter table generation_runs
  add column owner_account_id uuid references accounts (id) on delete cascade,
  add column sealed_brief bytea;
create index generation_runs_owner_idx on generation_runs (owner_account_id, created_at desc) where owner_account_id is not null;

alter table courses add column owner_account_id uuid references accounts (id) on delete cascade;
