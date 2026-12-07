create table platform_conversations (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references accounts (id) on delete cascade,
  subject          bytea not null,
  started_by       uuid references accounts (id) on delete set null,
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now(),
  person_read_at   timestamptz,
  team_read_at     timestamptz
);
create index platform_conversations_account_idx on platform_conversations (account_id, last_message_at desc);
create index platform_conversations_recent_idx on platform_conversations (last_message_at desc);

create table platform_messages (
  id                uuid primary key default gen_random_uuid(),
  conversation_id   uuid not null references platform_conversations (id) on delete cascade,
  author_account_id uuid references accounts (id) on delete set null,
  from_team         boolean not null,
  body              bytea not null,
  created_at        timestamptz not null default now()
);
create index platform_messages_conversation_idx on platform_messages (conversation_id, created_at);
create table inbox_blocks (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  blocker_id  uuid not null references users (id) on delete cascade,
  blocked_id  uuid not null references users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index inbox_blocks_blocked_idx on inbox_blocks (blocked_id);
alter table inbox_blocks enable row level security;
create policy tenant_isolation on inbox_blocks
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on inbox_blocks to academy_app;
alter table support_tickets drop constraint support_tickets_category_check;
alter table support_tickets add constraint support_tickets_category_check
  check (category in ('question', 'problem', 'access', 'billing', 'content', 'other', 'report'));
