create table erasure_log (
  id          uuid primary key,
  kind        text not null check (kind in ('membership', 'account')),
  tenant_id   uuid,
  user_id     uuid,
  account_id  uuid,
  erased_at   timestamptz not null default now(),
  check ((kind = 'membership') = (user_id is not null and tenant_id is not null)),
  check (kind = 'membership' or account_id is not null)
);
create index erasure_log_erased_at on erasure_log (erased_at);
revoke all on erasure_log from academy_app;
grant insert on erasure_log to academy_app;
create table erasure_file_cleanup (
  object_key  text primary key,
  erasure_id  uuid references erasure_log (id) on delete set null,
  queued_at   timestamptz not null default now(),
  attempts    int not null default 0,
  retry_at    timestamptz not null default now(),
  last_error  text,
  ticket_id   uuid references support_tickets (id) on delete set null
);
create index erasure_file_cleanup_due on erasure_file_cleanup (retry_at);
revoke all on erasure_file_cleanup from academy_app;
grant insert on erasure_file_cleanup to academy_app;
