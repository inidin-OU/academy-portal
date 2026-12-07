create table creative_class_links(
  space_id uuid primary key references creative_spaces(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  linked_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create function creative_can_link_class(sid uuid,cid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce(creative_manages_space(sid),false) and exists(
    select 1 from creative_spaces s join classes c on c.id=cid and c.tenant_id=s.tenant_id
    join users u on u.id=creative_user_id() and u.tenant_id=s.tenant_id
    where s.id=sid and s.scope='organisation' and s.kind='class' and s.status='active'
      and c.archived_at is null and u.erased_at is null and u.suspended_at is null and not u.external and 'trainer'=any(u.roles)
      and (c.created_by=u.id or exists(select 1 from class_members cm where cm.class_id=c.id and cm.user_id=u.id and cm.role='teacher'))
  )
$$;
alter table creative_class_links enable row level security;
grant select,insert,delete on creative_class_links to academy_app;
create policy creative_class_links_read on creative_class_links for select using(creative_manages_space(space_id));
create policy creative_class_links_add on creative_class_links for insert with check(
  linked_by=creative_user_id() and creative_can_link_class(space_id,class_id));
create policy creative_class_links_remove on creative_class_links for delete using(creative_manages_space(space_id));

create or replace function creative_member_role(sid uuid, include_invited boolean default false) returns text
language sql stable security definer set search_path=pg_catalog,public as $$
  select m.role from creative_members m join creative_spaces s on s.id=m.space_id
  where s.id=sid and creative_context_matches(s)
    and not exists(select 1 from platform_admins p where p.account_id=creative_account_id())
    and (m.role<>'trainer' or case when s.scope='platform' then exists(select 1 from creative_trainers t where t.account_id=m.account_id)
      else exists(select 1 from users u where u.id=m.user_id and 'trainer'=any(u.roles) and not u.external) end)
    and (case when s.scope='platform' then m.account_id=creative_account_id() else m.user_id=creative_user_id() end)
    and (m.status='active' or (include_invited and m.status='invited'))
    and exists(select 1 from creative_settings cfg where cfg.scope_key=coalesce(s.tenant_id::text,'platform') and cfg.enabled)
    and (m.source='manual' or exists(
      select 1 from creative_class_links l join classes c on c.id=l.class_id
      join class_members cm on cm.class_id=c.id and cm.user_id=m.user_id
      join users u on u.id=m.user_id and not u.external
      where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null
        and (m.role<>'trainer' or cm.role='teacher')
    ))
$$;

create function creative_member_source() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and (new.source<>old.source or new.source_class_id is distinct from old.source_class_id) then
    if not((new.source=old.source and new.source_class_id is null and old.source_class_id is not null
      and not exists(select 1 from classes where id=old.source_class_id))
      or (old.source='class' and new.source='class' and old.status='revoked' and new.status='invited'
        and creative_can_link_class(new.space_id,new.source_class_id))
      or (old.source='class' and old.status='revoked' and new.status='invited' and new.source='manual'
        and new.source_class_id is null and creative_manages_space(new.space_id))) then
      raise exception 'membership source is immutable' using errcode='AC003';
    end if;
  end if;
  if new.status='revoked' then return new; end if;
  if new.source='manual' and new.source_class_id is not null then raise exception 'invalid manual source' using errcode='AC003'; end if;
  if new.source='class' and not exists(
    select 1 from creative_class_links l join class_members cm on cm.class_id=l.class_id and cm.user_id=new.user_id
    join users u on u.id=cm.user_id and not u.external
    join classes c on c.id=l.class_id and c.archived_at is null
    where l.space_id=new.space_id and l.class_id=new.source_class_id
      and (new.role='student' or (new.role='trainer' and cm.role='teacher' and 'trainer'=any(u.roles)))
  ) then raise exception 'invalid class source' using errcode='AC003'; end if;
  return new;
end $$;
create trigger creative_member_source before insert or update on creative_members
for each row execute function creative_member_source();

create function creative_revoke_class_membership() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_table_name='class_members' then
    if tg_op='UPDATE' and new.role=old.role then return new; end if;
    update creative_members set status='revoked',updated_at=now()
      where source='class' and source_class_id=old.class_id and user_id=old.user_id and status<>'revoked';
  elsif tg_table_name='creative_class_links' then
    update creative_members set status='revoked',updated_at=now()
      where source='class' and space_id=old.space_id and source_class_id=old.class_id and status<>'revoked';
  else
    if tg_op='DELETE' or new.archived_at is not null then
      update creative_members set status='revoked',updated_at=now()
        where source='class' and source_class_id=old.id and status<>'revoked';
    end if;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger creative_class_member_removed after delete or update of role on class_members
for each row execute function creative_revoke_class_membership();
create trigger creative_class_unlinked before delete on creative_class_links
for each row execute function creative_revoke_class_membership();
create trigger creative_class_archived before delete or update of archived_at on classes
for each row execute function creative_revoke_class_membership();
revoke all on function creative_can_link_class(uuid,uuid) from public;
grant execute on function creative_can_link_class(uuid,uuid) to academy_app;
