alter table teams_apps add column bot boolean not null default false;
create table bot_conversations (
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  channel          text not null check (channel in ('teams', 'slack')),
  conversation_id  uuid not null references mentor_conversations (id) on delete cascade,
  last_at          timestamptz not null default now(),
  primary key (tenant_id, user_id, channel)
);
alter table bot_conversations enable row level security;
create policy tenant_isolation on bot_conversations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on bot_conversations to academy_app;
