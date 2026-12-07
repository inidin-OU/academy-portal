
create table server_history (
  host           text not null,
  node           text not null,
  sampled_at     timestamptz not null default now(),
  load           real not null,
  memory         real not null,
  disk           real not null,
  db_size_bytes  bigint
);
create index server_history_sampled_idx on server_history (sampled_at);

create table server_alerts (
  key          text primary key,
  host         text not null,
  metric       text not null check (metric in ('load', 'memory', 'disk', 'connections')),
  detail       text,
  value        real not null,
  limit_value  real not null,
  since        timestamptz not null default now(),
  ticket_id    uuid references support_tickets (id) on delete set null
);
alter table support_tickets drop constraint support_tickets_category_check;
alter table support_tickets add constraint support_tickets_category_check
  check (category in ('question', 'problem', 'access', 'billing', 'content', 'other', 'report', 'server'));
do $$
declare c text;
begin
  for c in select conname from pg_constraint
    where conrelid = 'support_tickets'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%reporter_account_id IS NOT NULL%'
  loop
    execute format('alter table support_tickets drop constraint %I', c);
  end loop;
end $$;
alter table support_tickets add constraint support_tickets_reporter_check
  check (reporter_account_id is not null or reporter_user_id is not null or category = 'server');
