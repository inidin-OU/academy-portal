create table creative_settings (
  scope_key text primary key,
  tenant_id uuid unique references tenants(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  check (scope_key = coalesce(tenant_id::text, 'platform'))
);
create table creative_trainers (
  account_id uuid primary key references accounts(id) on delete cascade,
  assigned_by uuid references accounts(id) on delete set null,
  created_at timestamptz not null default now()
);
create table creative_spaces (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('platform', 'organisation')),
  tenant_id uuid references tenants(id) on delete cascade,
  kind text not null check (kind in ('personal', 'individual', 'class', 'group')),
  title text not null check (length(title) between 1 and 200),
  description text not null default '' check (length(description) <= 5000),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'platform') = (tenant_id is null))
);
create index creative_spaces_tenant on creative_spaces(tenant_id);
create table creative_members (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces(id) on delete cascade,
  account_id uuid references accounts(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  role text not null check (role in ('owner', 'trainer', 'student', 'viewer', 'logistics', 'budget')),
  status text not null default 'invited' check (status in ('invited', 'active', 'revoked')),
  source text not null default 'manual' check (source in ('manual', 'class')),
  source_class_id uuid references classes(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(account_id, user_id) = 1),
  unique(space_id, account_id),
  unique(space_id, user_id)
);
create index creative_members_account on creative_members(account_id);
create index creative_members_user on creative_members(user_id);

create function creative_account_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.creative_account_id', true), '')::uuid
$$;
create function creative_user_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.creative_user_id', true), '')::uuid
$$;
create function creative_tenant_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.creative_tenant_id', true), '')::uuid
$$;
create function creative_context_matches(s creative_spaces) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case when s.scope = 'platform' then
    exists(select 1 from accounts a where a.id = creative_account_id() and a.tenant_id is null)
  else s.tenant_id = creative_tenant_id() and exists(
    select 1 from users u where u.id = creative_user_id() and u.tenant_id = s.tenant_id
      and u.account_id = creative_account_id() and u.erased_at is null and u.suspended_at is null
  ) end
$$;
create function creative_member_role(sid uuid, include_invited boolean default false) returns text
language sql stable security definer set search_path = pg_catalog, public as $$
  select m.role from creative_members m join creative_spaces s on s.id = m.space_id
  where s.id = sid and creative_context_matches(s)
    and not exists(select 1 from platform_admins p where p.account_id = creative_account_id())
    and (m.role <> 'trainer' or case when s.scope = 'platform' then exists(select 1 from creative_trainers t where t.account_id = m.account_id)
      else exists(select 1 from users u where u.id = m.user_id and 'trainer' = any(u.roles) and not u.external) end)
    and (case when s.scope = 'platform' then m.account_id = creative_account_id() else m.user_id = creative_user_id() end)
    and (m.status = 'active' or (include_invited and m.status = 'invited'))
    and exists(select 1 from creative_settings cfg where cfg.scope_key = coalesce(s.tenant_id::text, 'platform') and cfg.enabled)
$$;
create function creative_manages_space(sid uuid) returns boolean language sql stable as $$
  select coalesce(creative_member_role(sid) in ('owner', 'trainer'), false)
$$;
create function creative_creates_space(s creative_spaces) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select creative_context_matches(s)
    and s.created_by = case when s.scope = 'platform' then creative_account_id() else creative_user_id() end
    and not exists(select 1 from platform_admins where account_id = creative_account_id())
    and exists(select 1 from creative_settings cfg where cfg.scope_key = coalesce(s.tenant_id::text, 'platform') and cfg.enabled)
    and (s.kind in ('personal', 'group') or case when s.scope = 'platform' then
      exists(select 1 from creative_trainers where account_id = creative_account_id())
      else exists(select 1 from users where id = creative_user_id() and 'trainer' = any(roles) and not external) end)
$$;
create function creative_member_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare s creative_spaces;
begin
  if tg_op = 'UPDATE' and (new.space_id <> old.space_id or new.account_id is distinct from old.account_id or new.user_id is distinct from old.user_id) then
    raise exception 'creative member identity is immutable' using errcode = 'AC003';
  end if;
  if tg_op = 'UPDATE' and new.status = 'revoked' then return new; end if;
  select * into strict s from creative_spaces where id = new.space_id;
  if s.scope = 'platform' then
    if new.account_id is null or new.user_id is not null or not exists(
      select 1 from accounts a where a.id = new.account_id and a.tenant_id is null
        and not exists(select 1 from platform_admins p where p.account_id = a.id)
    ) then raise exception 'invalid creative platform member' using errcode = 'AC003'; end if;
  elsif new.user_id is null or new.account_id is not null or not exists(
    select 1 from users u where u.id = new.user_id and u.tenant_id = s.tenant_id and u.erased_at is null and u.suspended_at is null
  ) then raise exception 'invalid creative organisation member' using errcode = 'AC003';
  end if;
  if new.source_class_id is not null and not exists(select 1 from classes c where c.id = new.source_class_id and c.tenant_id = s.tenant_id) then
    raise exception 'invalid creative source class' using errcode = 'AC003';
  end if;
  if new.role = 'trainer' and not(case when s.scope = 'platform' then
    exists(select 1 from creative_trainers where account_id = new.account_id)
    else exists(select 1 from users where id = new.user_id and 'trainer' = any(roles) and not external) end) then
    raise exception 'creative trainer is not qualified' using errcode = 'AC003';
  end if;
  return new;
end $$;
create trigger creative_member_identity before insert or update on creative_members for each row execute function creative_member_identity();
create function creative_space_identity() returns trigger language plpgsql as $$
begin
  if new.scope <> old.scope or new.tenant_id is distinct from old.tenant_id or new.created_by <> old.created_by or new.kind <> old.kind then
    raise exception 'creative space identity is immutable' using errcode = 'AC003';
  end if;
  return new;
end $$;
create trigger creative_space_identity before update on creative_spaces for each row execute function creative_space_identity();

alter table creative_spaces enable row level security;
alter table creative_members enable row level security;
grant select, insert, update on creative_spaces, creative_members to academy_app;
create policy creative_spaces_read on creative_spaces for select using (
  creative_member_role(id, true) is not null or
  (creative_creates_space(creative_spaces) and not exists(select 1 from creative_members m where m.space_id = creative_spaces.id))
);
create policy creative_spaces_create on creative_spaces for insert with check (creative_creates_space(creative_spaces));
create policy creative_spaces_update on creative_spaces for update using (creative_manages_space(id)) with check (creative_manages_space(id));
create policy creative_members_read on creative_members for select using (
  creative_member_role(space_id) is not null or
  (creative_member_role(space_id, true) is not null and (account_id = creative_account_id() or user_id = creative_user_id()))
);
create function creative_bootstrap_owner(m creative_members) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists(select 1 from creative_spaces s where s.id = m.space_id
    and creative_creates_space(s) and m.role = 'owner' and m.status = 'active'
    and coalesce(m.account_id, m.user_id) = s.created_by
    and not exists(select 1 from creative_members old where old.space_id = s.id))
$$;
create policy creative_members_create on creative_members for insert with check (
  (creative_manages_space(space_id) and role <> 'owner') or creative_bootstrap_owner(creative_members)
);
create policy creative_members_update on creative_members for update using (
  creative_manages_space(space_id) and role <> 'owner'
) with check (role <> 'owner');
create function creative_accept_invitation(sid uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
declare affected int;
begin
  if creative_member_role(sid, true) is null then return false; end if;
  update creative_members m set status = 'active', updated_at = now()
    from creative_spaces s where s.id = sid and m.space_id = s.id and s.status = 'active'
      and m.status = 'invited' and creative_context_matches(s)
      and (case when s.scope = 'platform' then m.account_id = creative_account_id() else m.user_id = creative_user_id() end);
  get diagnostics affected = row_count;
  return affected = 1;
end $$;

revoke all on function creative_context_matches(creative_spaces), creative_member_role(uuid, boolean),
  creative_creates_space(creative_spaces), creative_bootstrap_owner(creative_members), creative_accept_invitation(uuid) from public;
grant execute on function creative_context_matches(creative_spaces), creative_member_role(uuid, boolean),
  creative_creates_space(creative_spaces), creative_bootstrap_owner(creative_members), creative_accept_invitation(uuid) to academy_app;

create function creative_member_name(member_id uuid) returns text
language sql stable security definer set search_path = pg_catalog, public as $$
  select case when creative_member_role(m.space_id) is not null then coalesce(
    (select name from accounts where id = m.account_id), (select name from users where id = m.user_id)
  ) else null end from creative_members m where m.id = member_id
$$;
revoke all on function creative_member_name(uuid) from public;
grant execute on function creative_member_name(uuid) to academy_app;
create table creative_events (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces(id) on delete cascade,
  actor_id uuid not null,
  type text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index creative_events_pending on creative_events(created_at) where processed_at is null;
alter table creative_events enable row level security;
grant insert on creative_events to academy_app;
create policy creative_events_insert on creative_events for insert with check (
  creative_member_role(space_id) is not null and actor_id in (creative_account_id(), creative_user_id())
);
