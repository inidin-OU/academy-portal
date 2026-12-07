
create table companion_memories (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  kind             text not null check (kind in ('goal', 'interest', 'prior', 'preference', 'tech', 'constraint', 'misconception', 'career', 'other')),
  text             text not null,  -- sealed under the person's key
  source           text not null check (source in ('conversation', 'manual')),
  conversation_id  uuid references mentor_conversations (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index companion_memories_user_idx on companion_memories (user_id, updated_at desc);

create table companion_summaries (
  conversation_id  uuid primary key references mentor_conversations (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  text             text not null,  -- sealed under the person's key
  created_at       timestamptz not null default now()
);
create index companion_summaries_user_idx on companion_summaries (user_id, created_at desc);

create table companion_settings (
  user_id         uuid primary key references users (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  memory_paused   boolean not null default false,
  retention_days  int check (retention_days between 1 and 3650),
  updated_at      timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['companion_memories', 'companion_summaries', 'companion_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format(
      'create policy companion_owner on %I as restrictive
         using (user_id = app_user_id())
         with check (user_id = app_user_id())',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create table companion_jobs (
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  kind             text not null check (kind in ('summary', 'retention')),
  conversation_id  uuid references mentor_conversations (id) on delete cascade,
  platform         boolean not null default false,
  due_at           timestamptz not null,
  unique nulls not distinct (kind, user_id, conversation_id)
);
create index companion_jobs_due_idx on companion_jobs (due_at);
alter table companion_jobs enable row level security;
create policy tenant_isolation on companion_jobs
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on companion_jobs to academy_app;
create or replace function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from companion_memories where user_id = p_user;
  delete from companion_settings where user_id = p_user;
  delete from companion_jobs where user_id = p_user;
  delete from mentor_conversations where user_id = p_user;
  get diagnostics n = row_count;
  update person_keys set status = 'destroyed', wrapped_key = null, retired_at = coalesce(retired_at, now())
    where owner_kind = 'user' and owner_id = p_user and status <> 'destroyed';
  perform set_config('app.user_id', coalesce(prev, ''), true);
  return n;
end $$;
