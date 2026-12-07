-- deploy: contract (the code before ADR 0450 still reads platform_admins: deploy the new code first)
create or replace function has_second_step(p_account uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from accounts where id = p_account and totp_enabled_at is not null)
    or exists (select 1 from passkeys where account_id = p_account)
$$;
create or replace function console_account_has_second_step(p_account uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select has_second_step(p_account)
$$;
create or replace function creative_platform_trainer(p_account uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from creative_trainers where account_id = p_account) and has_second_step(p_account)
$$;
revoke all on function has_second_step(uuid), console_account_has_second_step(uuid), creative_platform_trainer(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant execute on function console_account_has_second_step(uuid) to academy_admin_core;
  end if;
end $$;
create or replace function accounts_scope() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tenant_id is null then return null; end if;
  if exists (select 1 from users u where u.account_id = new.id and u.erased_at is null and u.tenant_id <> new.tenant_id) then
    raise exception 'an organisation''s account belongs to that organisation alone' using errcode = 'AC002';
  end if;
  return null;
end
$$;

create or replace function users_learner_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null or new.erased_at is not null then return null; end if;
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is null)
     and not (new.external and new.roles <@ array['student', 'mentee']::text[]) then
    raise exception 'a platform account only learns in organisations' using errcode = 'AC002';
  end if;
  return null;
end
$$;

create or replace function creative_creates_space(s creative_spaces) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select creative_context_matches(s)
    and s.created_by = case when s.scope = 'platform' then creative_account_id() else creative_user_id() end
    and exists(select 1 from creative_settings cfg where cfg.scope_key = coalesce(s.tenant_id::text, 'platform') and cfg.enabled)
    and (s.kind in ('personal', 'group') or case when s.scope = 'platform' then
      creative_platform_trainer(creative_account_id())
      else exists(select 1 from users where id = creative_user_id() and 'trainer' = any(roles) and not external) end)
$$;

create or replace function creative_member_identity() returns trigger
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
    ) then raise exception 'invalid creative platform member' using errcode = 'AC003'; end if;
  elsif new.user_id is null or new.account_id is not null or not exists(
    select 1 from users u where u.id = new.user_id and u.tenant_id = s.tenant_id and u.erased_at is null and u.suspended_at is null
  ) then raise exception 'invalid creative organisation member' using errcode = 'AC003';
  end if;
  if new.source_class_id is not null and not exists(select 1 from classes c where c.id = new.source_class_id and c.tenant_id = s.tenant_id) then
    raise exception 'invalid creative source class' using errcode = 'AC003';
  end if;
  if new.role = 'trainer' and not(case when s.scope = 'platform' then
    creative_platform_trainer(new.account_id)
    else exists(select 1 from users where id = new.user_id and 'trainer' = any(roles) and not external) end) then
    raise exception 'creative trainer is not qualified' using errcode = 'AC003';
  end if;
  return new;
end $$;

create or replace function creative_reviewer_available(mid uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
 select exists(select 1 from creative_members m join creative_spaces s on s.id=m.space_id
  where m.id=mid and m.status='active' and m.role in ('owner','trainer')
   and creative_member_role(s.id) in ('owner','trainer','student','viewer')
   and case when s.scope='platform' then exists(select 1 from accounts a where a.id=m.account_id and a.tenant_id is null
     and (m.role<>'trainer' or creative_platform_trainer(a.id)))
    else exists(select 1 from users u where u.id=m.user_id and u.tenant_id=s.tenant_id
      and u.erased_at is null and u.suspended_at is null and u.account_id is not null
      and (m.role<>'trainer' or 'trainer'=any(u.roles) and not u.external)) end
   and (m.source='manual' or exists(select 1 from creative_class_links l join classes c on c.id=l.class_id
     join class_members cm on cm.class_id=c.id and cm.user_id=m.user_id join users u on u.id=m.user_id and not u.external
     where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null and (m.role<>'trainer' or cm.role='teacher')))
 )
$$;

create or replace function creative_principal_member(sid uuid, include_invited boolean default false) returns creative_members
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare s creative_spaces; m creative_members;
begin
  select * into s from creative_spaces where id=sid;
  if not found then return null; end if;
  if s.scope='platform' then
    select * into m from creative_members where space_id=sid and account_id=creative_account_id();
  else
    select * into m from creative_members where space_id=sid and user_id=creative_user_id();
  end if;
  if not found then return null; end if;
  if (m.status='active' or (include_invited and m.status='invited')) is not true then return null; end if;
  if creative_context_matches(s) is not true
    or not exists(select 1 from creative_settings where scope_key=coalesce(s.tenant_id::text,'platform') and enabled)
    then return null; end if;
  if m.role='trainer' then
    if s.scope='platform' then
      if not creative_platform_trainer(m.account_id) then return null; end if;
    elsif not exists(select 1 from users where id=m.user_id and 'trainer'=any(roles) and not external) then return null;
    end if;
  end if;
  if m.source<>'manual' and not exists(
    select 1 from creative_class_links l join classes c on c.id=l.class_id
    join class_members cm on cm.class_id=c.id and cm.user_id=m.user_id
    join users u on u.id=m.user_id and (not u.external or c.access<>'internal')
    where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null
      and (m.role<>'trainer' or cm.role='teacher')
  ) then return null; end if;
  return m;
end $$;
drop table platform_admins;
drop function if exists platform_admins_scope();
delete from support_ticket_mail_tokens where side = 'platform';
update support_tickets set assignee_account_id = null where queue = 'platform' and assignee_account_id is not null;
create table lab_reference_authors (
  account_id  uuid primary key references accounts (id) on delete cascade,
  granted_at  timestamptz not null default now()
);
revoke all on lab_reference_authors from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, delete on lab_reference_authors to academy_admin_core;
  end if;
end $$;
