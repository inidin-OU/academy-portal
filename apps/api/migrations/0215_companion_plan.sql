
alter table mentor_conversations drop constraint mentor_conversations_scope_check;
alter table mentor_conversations add constraint mentor_conversations_scope_check check (scope in ('courses', 'knowledge', 'plan'));
alter table mentor_messages add column ui jsonb;
create table companion_wishes (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  conversation_id  uuid unique references mentor_conversations (id) on delete set null,
  status           text not null default 'open' check (status in ('open', 'confirmed', 'dropped')),
  brief            jsonb not null,  -- the wish's fields, sealed under the person's key
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index companion_wishes_user_idx on companion_wishes (user_id, updated_at desc);

alter table companion_wishes enable row level security;
alter table companion_wishes force row level security;
create policy tenant_isolation on companion_wishes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on companion_wishes as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on companion_wishes to academy_app;
create or replace function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from companion_wishes where user_id = p_user;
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
