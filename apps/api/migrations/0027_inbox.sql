
create table conversations (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  kind             text not null check (kind in ('direct', 'question', 'live')),
  subject          text not null,
  context          jsonb not null default '{}',
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now()
);
create unique index conversations_live_session_idx on conversations (tenant_id, (context->>'sessionId')) where kind = 'live';
alter table conversations enable row level security;
create policy tenant_isolation on conversations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on conversations to academy_app;

create table conversation_members (
  conversation_id  uuid not null references conversations (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  joined_at        timestamptz not null default now(),
  last_read_at     timestamptz,
  notified_at      timestamptz,
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on conversation_members (tenant_id, user_id);
alter table conversation_members enable row level security;
create policy tenant_isolation on conversation_members
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on conversation_members to academy_app;

create table messages (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  conversation_id  uuid not null references conversations (id) on delete cascade,
  author_id        uuid references users (id) on delete set null,
  body             text not null,
  created_at       timestamptz not null default now()
);
create index messages_conversation_idx on messages (conversation_id, created_at);
alter table messages enable row level security;
create policy tenant_isolation on messages
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on messages to academy_app;
