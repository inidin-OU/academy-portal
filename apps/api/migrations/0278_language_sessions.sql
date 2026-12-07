create table language_sessions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  language         text not null check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  conversation_id  uuid not null references mentor_conversations (id) on delete cascade,
  mode             text not null check (mode in ('guided', 'situation', 'free', 'focus')),
  correction       text not null check (correction in ('immediate', 'after_turn', 'after_activity', 'on_request')),
  focus            text not null check (focus in ('all', 'grammar', 'vocabulary', 'pronunciation', 'fluency')),
  plan             jsonb not null,
  status           text not null default 'active' check (status in ('active', 'paused', 'done')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index language_sessions_mine on language_sessions (user_id, language, updated_at desc);

alter table language_sessions enable row level security;
alter table language_sessions force row level security;
create policy tenant_isolation on language_sessions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on language_sessions as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on language_sessions to academy_app;
