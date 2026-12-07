create function creative_principal_member(sid uuid, include_invited boolean default false) returns creative_members
language plpgsql stable security definer set search_path=pg_catalog,public as $$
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
    or exists(select 1 from platform_admins where account_id=creative_account_id())
    or not exists(select 1 from creative_settings where scope_key=coalesce(s.tenant_id::text,'platform') and enabled)
    then return null; end if;
  if m.role='trainer' then
    if s.scope='platform' then
      if not exists(select 1 from creative_trainers where account_id=m.account_id) then return null; end if;
    elsif not exists(select 1 from users where id=m.user_id and 'trainer'=any(roles) and not external) then return null;
    end if;
  end if;
  if m.source<>'manual' and not exists(
    select 1 from creative_class_links l join classes c on c.id=l.class_id
    join class_members cm on cm.class_id=c.id and cm.user_id=m.user_id
    join users u on u.id=m.user_id and not u.external
    where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null
      and (m.role<>'trainer' or cm.role='teacher')
  ) then return null; end if;
  return m;
end $$;
revoke all on function creative_principal_member(uuid,boolean) from public;

create or replace function creative_member_role(sid uuid, include_invited boolean default false) returns text
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members;
begin m=creative_principal_member(sid,include_invited);return m.role;end $$;

create or replace function creative_current_member_id(sid uuid) returns uuid
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members;
begin m=creative_principal_member(sid);return m.id;end $$;

create or replace function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members;
begin
  writing=coalesce(writing,true);
  m=creative_principal_member(a.space_id);
  if m.id is null or m.role not in ('owner','trainer','student','viewer') then return false; end if;
  if writing and (a.archived or m.role not in ('owner','trainer','student')
    or not exists(select 1 from creative_spaces where id=a.space_id and status='active')) then return false; end if;
  return coalesce(a.owner_id=m.id or (a.visibility='space' and (not writing or a.space_role='editor'))
    or exists(select 1 from creative_artifact_shares where artifact_id=a.id and member_id=m.id and (not writing or role='editor')),false);
end $$;

create or replace function creative_artifact_owner(aid uuid) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare a creative_artifacts; m creative_members;
begin
  select * into a from creative_artifacts where id=aid;
  if not found then return false; end if;
  m=creative_principal_member(a.space_id);
  return coalesce(m.id=a.owner_id and m.role in ('owner','trainer','student','viewer'),false);
end $$;
