create table maintenance_windows (
  id              uuid primary key default gen_random_uuid(),
  starts_at       timestamptz not null,
  planned_end_at  timestamptz not null,
  reason          text not null check (length(reason) between 1 and 2000),
  public_note     jsonb not null default '{}' check (jsonb_typeof(public_note) = 'object'),
  short_notice    text check (length(short_notice) <= 2000),
  announced_at    timestamptz,
  announced_by    text,
  locked_at       timestamptz,
  locked_by       text,
  testing_since   timestamptz,
  test_accounts   uuid[] not null default '{}',
  ended_at        timestamptz,
  ended_by        text,
  cancelled_at    timestamptz,
  cancelled_by    text,
  created_by      text not null check (length(created_by) between 3 and 320),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (planned_end_at > starts_at),
  check (cardinality(test_accounts) <= 50),
  check (ended_at is null or locked_at is not null or announced_at is not null),
  check (cancelled_at is null or (locked_at is null and ended_at is null)),
  check (testing_since is null or ended_at is null or testing_since <= ended_at)
);
create index maintenance_windows_open_idx on maintenance_windows (starts_at) where ended_at is null and cancelled_at is null;
create table maintenance_notices (
  window_id   uuid not null references maintenance_windows (id) on delete cascade,
  account_id  uuid not null,
  kind        text not null check (kind in ('announced', 'changed', 'cancelled')),
  sent_at     timestamptz,
  error       text,
  primary key (window_id, account_id, kind)
);
create table maintenance_backups (
  id           uuid primary key default gen_random_uuid(),
  window_id    uuid not null references maintenance_windows (id),
  status       text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  location     text,
  size_bytes   bigint,
  checksum     text,
  commits      jsonb not null default '{}',
  error        text,
  restored_at  timestamptz,
  restore_status text check (restore_status in ('running', 'done', 'failed')),
  restore_error  text
);
create index maintenance_backups_window_idx on maintenance_backups (window_id, started_at desc);
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update on maintenance_windows to academy_admin_core;
    grant select on maintenance_notices, maintenance_backups to academy_admin_core;
  end if;
end $$;
