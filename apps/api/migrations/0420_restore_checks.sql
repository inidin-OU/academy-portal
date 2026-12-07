create table restore_checks (
  id               uuid primary key default gen_random_uuid(),
  trigger          text not null check (trigger in ('timer', 'manual')),
  status           text not null default 'running' check (status in ('running', 'passed', 'failed')),
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  backup_taken_at  timestamptz,
  checks           jsonb not null default '[]' check (jsonb_typeof(checks) = 'array'),
  portal_commit    text check (portal_commit ~ '^[0-9a-f]{40}$'),
  ticket_id        uuid references support_tickets (id) on delete set null,
  overdue_ticket_id uuid references support_tickets (id) on delete set null
);
create index restore_checks_started_idx on restore_checks (started_at desc);
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on restore_checks to academy_admin_core;
  end if;
end $$;
