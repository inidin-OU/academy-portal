alter table erasure_log drop constraint if exists erasure_log_kind_check;
alter table erasure_log drop constraint if exists erasure_log_check;
alter table erasure_log drop constraint if exists erasure_log_check1;
alter table erasure_log add constraint erasure_log_kind_check check (kind in ('membership', 'account', 'organisation'));
alter table erasure_log add constraint erasure_log_ids_check check (case kind
  when 'membership' then user_id is not null and tenant_id is not null
  when 'account' then account_id is not null and not (user_id is not null and tenant_id is not null)
  else tenant_id is not null and user_id is null and account_id is null end);
alter table erasure_file_cleanup add column last_tried_at timestamptz;
create table erasure_replays (
  erasure_id      uuid primary key,
  kind            text not null check (kind in ('membership', 'account', 'organisation')),
  status          text not null check (status in ('pending', 'failed', 'queued')),
  attempts        int not null default 0 check (attempts >= 0),
  first_tried_at  timestamptz not null default now(),
  last_tried_at   timestamptz,
  next_try_at     timestamptz not null default now(),
  error           text check (error ~ '^[a-z0-9_]{1,64}$'),
  job_id          uuid references platform_jobs (id) on delete set null,
  ticket_id       uuid references support_tickets (id) on delete set null
);
create index erasure_replays_due on erasure_replays (next_try_at) where status in ('pending', 'failed');
revoke all on erasure_replays from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on erasure_log to academy_admin_core;
    grant select, update on erasure_file_cleanup, erasure_replays to academy_admin_core;
  end if;
end $$;
