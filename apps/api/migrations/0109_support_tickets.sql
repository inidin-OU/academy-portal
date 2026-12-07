
create table support_tickets (
  id                  uuid primary key default gen_random_uuid(),
  number              bigint generated always as identity unique,
  tenant_id           uuid references tenants (id) on delete cascade,
  reporter_account_id uuid references accounts (id) on delete cascade,
  reporter_user_id    uuid references users (id) on delete cascade,
  queue               text not null check (queue in ('organisation', 'platform')),
  escalated_at        timestamptz,
  subject             text not null,
  category            text not null check (category in ('question', 'problem', 'access', 'billing', 'content', 'other')),
  priority            text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status              text not null default 'new' check (status in ('new', 'open', 'waiting', 'resolved', 'closed')),
  assignee_account_id uuid references accounts (id) on delete set null,
  context             jsonb not null default '{}',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (reporter_account_id is not null or reporter_user_id is not null)
);
create index support_tickets_queue_idx on support_tickets (queue, status, updated_at desc);
create index support_tickets_tenant_idx on support_tickets (tenant_id, updated_at desc);
create index support_tickets_reporter_idx on support_tickets (reporter_account_id, updated_at desc);

create table support_ticket_messages (
  id                uuid primary key default gen_random_uuid(),
  ticket_id         uuid not null references support_tickets (id) on delete cascade,
  author_account_id uuid references accounts (id) on delete set null,
  author_user_id    uuid references users (id) on delete set null,
  side              text not null check (side in ('reporter', 'organisation', 'platform')),
  body              text not null,
  internal          boolean not null default false,
  created_at        timestamptz not null default now()
);
create index support_ticket_messages_ticket_idx on support_ticket_messages (ticket_id, created_at);

create table support_ticket_files (
  id           uuid primary key default gen_random_uuid(),
  ticket_id    uuid not null references support_tickets (id) on delete cascade,
  message_id   uuid not null references support_ticket_messages (id) on delete cascade,
  filename     text not null,
  content_type text not null,
  size_bytes   bigint not null,
  storage_key  text not null,
  created_at   timestamptz not null default now()
);
create index support_ticket_files_message_idx on support_ticket_files (message_id);
create table support_ticket_events (
  id               bigint generated always as identity primary key,
  ticket_id        uuid not null references support_tickets (id) on delete cascade,
  actor_account_id uuid references accounts (id) on delete set null,
  actor_user_id    uuid references users (id) on delete set null,
  kind             text not null check (kind in ('opened', 'status', 'priority', 'assigned', 'escalated')),
  value            text,
  created_at       timestamptz not null default now()
);
create index support_ticket_events_ticket_idx on support_ticket_events (ticket_id, id);
