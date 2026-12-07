alter table companion_wishes drop constraint companion_wishes_status_check;
alter table companion_wishes add constraint companion_wishes_status_check check (status in ('open', 'confirmed', 'matched', 'no_match', 'dropped'));
create table companion_path_steps (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  wish_id     uuid references companion_wishes (id) on delete set null,
  course_id   uuid not null references courses (id) on delete cascade,
  position    int not null,
  reason      text,
  added_at    timestamptz not null default now(),
  done_at     timestamptz,
  unique (user_id, course_id)
);
create index companion_path_steps_user_idx on companion_path_steps (user_id, position);
create table companion_placements (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  wish_id     uuid not null references companion_wishes (id) on delete cascade,
  questions   jsonb not null,  -- sealed under the person's key, answers included; never sent as is
  score       real,
  created_at  timestamptz not null default now(),
  answered_at timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['companion_path_steps', 'companion_placements'] loop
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
create or replace function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from companion_path_steps where user_id = p_user;
  delete from companion_placements where user_id = p_user;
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
