alter table classes
  add column access text not null default 'internal' check (access in ('internal', 'public', 'private')),
  add column course_id uuid references courses (id) on delete set null,
  add constraint classes_course_public check (course_id is null or access = 'public');
create function class_join_from_course() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    insert into class_members (tenant_id, class_id, user_id, role)
      select c.tenant_id, c.id, new.user_id, 'learner' from classes c
      where c.course_id = new.course_id and c.access = 'public' and c.archived_at is null
    on conflict (class_id, user_id) do nothing;
  end if;
  return new;
end $$;
create trigger class_join_from_course after insert or update of status on course_enrollments
  for each row execute function class_join_from_course();
do $$ begin
  if not exists (select 1 from creative_class_links group by class_id having count(*) > 1) then
    create unique index creative_class_links_one_room on creative_class_links (class_id);
  end if;
end $$;
create function class_creative_space(cid uuid) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
  select l.space_id from creative_class_links l join creative_spaces s on s.id=l.space_id
  where l.class_id=cid order by (s.status='active') desc, l.created_at limit 1
$$;
revoke all on function class_creative_space(uuid) from public;
grant execute on function class_creative_space(uuid) to academy_app;
create or replace function creative_principal_member(sid uuid, include_invited boolean default false) returns creative_members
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
    join users u on u.id=m.user_id and (not u.external or c.access<>'internal')
    where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null
      and (m.role<>'trainer' or cm.role='teacher')
  ) then return null; end if;
  return m;
end $$;

create or replace function creative_member_source() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and (new.source<>old.source or new.source_class_id is distinct from old.source_class_id) then
    if not((new.source=old.source and new.source_class_id is null and old.source_class_id is not null
      and not exists(select 1 from classes where id=old.source_class_id))
      or (old.source='class' and new.source='class' and old.status='revoked' and new.status in ('invited','active')
        and exists(select 1 from creative_class_links where space_id=new.space_id and class_id=new.source_class_id))
      or (old.source='class' and old.status='revoked' and new.status='invited' and new.source='manual'
        and new.source_class_id is null and creative_manages_space(new.space_id))) then
      raise exception 'membership source is immutable' using errcode='AC003';
    end if;
  end if;
  if new.status='revoked' then return new; end if;
  if new.source='manual' and new.source_class_id is not null then raise exception 'invalid manual source' using errcode='AC003'; end if;
  if new.source='class' and not exists(
    select 1 from creative_class_links l join class_members cm on cm.class_id=l.class_id and cm.user_id=new.user_id
    join classes c on c.id=l.class_id and c.archived_at is null
    join users u on u.id=cm.user_id and (not u.external or c.access<>'internal')
    where l.space_id=new.space_id and l.class_id=new.source_class_id
      and (new.role='student' or (new.role='trainer' and cm.role='teacher' and 'trainer'=any(u.roles) and not u.external))
  ) then raise exception 'invalid class source' using errcode='AC003'; end if;
  return new;
end $$;
create function creative_sync_class(sid uuid, uid uuid default null) returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n integer;
begin
  insert into creative_members (space_id, user_id, role, status, source, source_class_id)
    select l.space_id, cm.user_id,
      case when cm.role='teacher' and 'trainer'=any(u.roles) and not u.external then 'trainer' else 'student' end,
      'active', 'class', l.class_id
    from creative_class_links l join classes c on c.id=l.class_id and c.archived_at is null
    join creative_spaces s on s.id=l.space_id and s.status='active'
    join class_members cm on cm.class_id=l.class_id
    join users u on u.id=cm.user_id and u.erased_at is null and u.suspended_at is null and (not u.external or c.access<>'internal')
    where l.space_id=sid and (uid is null or cm.user_id=uid)
  on conflict (space_id, user_id) do update set role=excluded.role, status='active', source_class_id=excluded.source_class_id, updated_at=now()
    where creative_members.source='class' and (creative_members.status<>'active' or creative_members.role<>excluded.role);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function creative_sync_class(uuid, uuid) from public;
grant execute on function creative_sync_class(uuid, uuid) to academy_app;
create function creative_class_member_sync() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  perform creative_sync_class(l.space_id, new.user_id) from creative_class_links l where l.class_id=new.class_id;
  return new;
end $$;
create trigger creative_class_member_sync after insert or update of role on class_members
  for each row execute function creative_class_member_sync();
select creative_sync_class(space_id) from creative_class_links;
alter table creative_spaces add column default_work_mode text not null default 'closed'
  check (default_work_mode in ('open', 'closed', 'groups'));
alter table creative_projects
  add column work_mode text not null default 'closed' check (work_mode in ('open', 'closed', 'groups')),
  add column gallery_open boolean not null default false;

create table creative_project_groups (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references creative_projects (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);
create table creative_project_group_members (
  project_id uuid not null references creative_projects (id) on delete cascade,
  group_id uuid not null references creative_project_groups (id) on delete cascade,
  member_id uuid not null references creative_members (id) on delete cascade,
  primary key (project_id, member_id)
);
create index creative_project_group_members_group on creative_project_group_members (group_id);

create function creative_group_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not exists (select 1 from creative_project_groups g join creative_projects p on p.id=g.project_id
      join creative_members m on m.space_id=p.space_id
      where g.id=new.group_id and g.project_id=new.project_id and m.id=new.member_id and m.status='active') then
    raise exception 'group member must be in the project''s room' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_group_identity before insert or update on creative_project_group_members
  for each row execute function creative_group_identity();

alter table creative_project_groups enable row level security;
alter table creative_project_group_members enable row level security;
grant select, insert, update, delete on creative_project_groups, creative_project_group_members to academy_app;
create policy creative_groups_read on creative_project_groups for select using (creative_project_access(project_id));
create policy creative_groups_write on creative_project_groups for all
  using (creative_project_access(project_id, true)) with check (creative_project_access(project_id, true));
create policy creative_group_members_read on creative_project_group_members for select using (creative_project_access(project_id));
create policy creative_group_members_write on creative_project_group_members for all
  using (creative_project_access(project_id, true)) with check (creative_project_access(project_id, true));
alter table creative_artifacts add column project_id uuid references creative_projects (id) on delete set null;
create index creative_artifacts_project on creative_artifacts (project_id) where project_id is not null;
alter table creative_artifacts drop constraint creative_artifacts_kind_check;
alter table creative_artifacts add constraint creative_artifacts_kind_check
  check (kind in ('document', 'file', 'link', 'whiteboard', 'mermaid', 'protocol'));

create function creative_artifact_project() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' then
    if new.project_id is not null and not exists(select 1 from creative_projects p
        where p.id=new.project_id and p.space_id=new.space_id and not p.archived) then
      raise exception 'invalid artifact project' using errcode='AC004';
    end if;
  elsif new.project_id is distinct from old.project_id
    and not (new.project_id is null and not exists(select 1 from creative_projects where id=old.project_id)) then
    raise exception 'artifact project is immutable' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_artifact_project before insert or update on creative_artifacts
  for each row execute function creative_artifact_project();
create or replace function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members; p creative_projects; owner_role text; same_group boolean;
begin
  writing=coalesce(writing,true);
  m=creative_principal_member(a.space_id);
  if m.id is null or m.role not in ('owner','trainer','student','viewer') then return false; end if;
  if writing and (a.archived or m.role not in ('owner','trainer','student')
    or not exists(select 1 from creative_spaces where id=a.space_id and status='active')) then return false; end if;
  if a.owner_id=m.id then return true; end if;
  if a.project_id is not null then
    select * into p from creative_projects where id=a.project_id;
    if found then
      select role into owner_role from creative_members where id=a.owner_id;
      if owner_role in ('owner','trainer') then
        return not writing or (a.visibility='space' and a.space_role='editor');
      end if;
      same_group = p.work_mode='groups' and exists(select 1 from creative_project_group_members mine
        join creative_project_group_members theirs on theirs.group_id=mine.group_id
        where mine.project_id=p.id and mine.member_id=m.id and theirs.member_id=a.owner_id);
      if writing then
        return same_group or (p.work_mode='open' and ((a.visibility='space' and a.space_role='editor')
          or exists(select 1 from creative_artifact_shares where artifact_id=a.id and member_id=m.id and role='editor')));
      end if;
      return m.role in ('owner','trainer') or p.gallery_open or p.work_mode='open' or same_group;
    end if;
  end if;
  return coalesce((a.visibility='space' and (not writing or a.space_role='editor'))
    or exists(select 1 from creative_artifact_shares where artifact_id=a.id and member_id=m.id and (not writing or role='editor')),false);
end $$;

create function creative_project_open(pid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select work_mode='open' from creative_projects where id=pid), true)
$$;
create or replace function creative_version_access(vid uuid, operation text default 'read') returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
    and operation in ('read','comment','derive')
    and (operation='read' or (s.status='active' and creative_member_role(a.space_id) in ('owner','trainer','student')))
    and (a.owner_id=creative_current_member_id(a.space_id)
      or (operation='read' and creative_artifact_permission(a))
      or (a.project_id is not null and operation='comment' and creative_artifact_permission(a))
      or ((a.project_id is null or creative_project_open(a.project_id)) and (
        (cfg.space_read and (operation='read' or operation='comment' and cfg.space_comment or operation='derive' and cfg.space_derive))
        or exists(select 1 from creative_version_grants g where g.version_id=v.id
          and g.member_id=creative_current_member_id(a.space_id)
          and (g.expires_at is null or g.expires_at>now())
          and (operation='read' or operation='comment' and g.comment or operation='derive' and g.derive)))))
    from creative_versions v join creative_artifacts a on a.id=v.artifact_id
    join creative_spaces s on s.id=a.space_id join creative_version_settings cfg on cfg.version_id=v.id
    where v.id=vid),false)
$$;
create table creative_dates (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces (id) on delete cascade,
  project_id uuid references creative_projects (id) on delete set null,
  kind text not null check (kind in ('consultation', 'walkthrough', 'deadline', 'other')),
  title text not null check (length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  link text check (link is null or (length(link) <= 2000 and link ~ '^https?://')),
  note text not null default '' check (length(note) <= 2000),
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index creative_dates_space on creative_dates (space_id, starts_at);
alter table creative_dates enable row level security;
grant select, insert, update, delete on creative_dates to academy_app;
create policy creative_dates_read on creative_dates for select using (creative_member_role(space_id) is not null);
create policy creative_dates_write on creative_dates for all
  using (creative_manages_space(space_id)) with check (creative_manages_space(space_id));
create table material_kits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  created_by uuid references users (id) on delete set null,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index material_kits_tenant on material_kits (tenant_id, title);
create table material_kit_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  kit_id uuid not null references material_kits (id) on delete cascade,
  number integer not null check (number > 0),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 200),
  instructions text not null default '' check (length(instructions) <= 20000),
  shipping_cents integer check (shipping_cents is null or shipping_cents between 0 and 10000000),
  currency text not null default 'eur' check (currency in ('eur', 'chf', 'usd', 'gbp')),
  total_cents integer check (total_cents is null or total_cents between 0 and 100000000),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kit_id, number)
);
alter table material_kits enable row level security;
alter table material_kit_versions enable row level security;
create policy tenant_isolation on material_kits
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy tenant_isolation on material_kit_versions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on material_kits to academy_app;
grant select, insert on material_kit_versions to academy_app;

alter table creative_projects add column kit_version_id uuid references material_kit_versions (id) on delete set null;
alter table courses add column material_kit_version_id uuid references material_kit_versions (id) on delete set null;
create table creative_kit_packages (
  project_id uuid not null references creative_projects (id) on delete cascade,
  member_id uuid not null references creative_members (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'sent', 'received', 'problem')),
  problem text not null default '' check (length(problem) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (project_id, member_id)
);
create function creative_project_space(pid uuid) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
  select space_id from creative_projects where id=pid
$$;
revoke all on function creative_project_space(uuid), creative_project_open(uuid) from public;
grant execute on function creative_project_space(uuid), creative_project_open(uuid) to academy_app;
alter table creative_kit_packages enable row level security;
grant select, insert, update on creative_kit_packages to academy_app;
create policy creative_kit_packages_read on creative_kit_packages for select using (
  creative_manages_space(creative_project_space(project_id))
  or member_id = creative_current_member_id(creative_project_space(project_id)));
create policy creative_kit_packages_manage on creative_kit_packages for insert
  with check (creative_project_access(project_id, true));
create policy creative_kit_packages_update on creative_kit_packages for update
  using (creative_project_access(project_id, true)
    or member_id = creative_current_member_id(creative_project_space(project_id)))
  with check (creative_project_access(project_id, true)
    or (member_id = creative_current_member_id(creative_project_space(project_id)) and status in ('received', 'problem')));
create table account_addresses (
  account_id uuid primary key references accounts (id) on delete cascade,
  sealed text not null,
  updated_at timestamptz not null default now()
);
create table account_address_reads (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  tenant_id uuid references tenants (id) on delete cascade,
  reader_user_id uuid references users (id) on delete set null,
  purpose text not null check (purpose in ('kit_packing', 'kit_export')),
  project_id uuid references creative_projects (id) on delete set null,
  created_at timestamptz not null default now()
);
create index account_address_reads_account on account_address_reads (account_id, created_at desc);
do $$ begin
  if not exists (select 1 from material_templates) and not exists (select 1 from material_budgets)
    and not exists (select 1 from material_packages) and not exists (select 1 from material_addresses) then
    drop table material_exports, material_addresses, material_issues, material_shipments, material_packages,
      material_cost_entries, material_budget_lines, material_budgets, material_template_versions, material_templates cascade;
    drop function if exists material_template_role(uuid), material_receives(uuid, uuid), material_revision(), creative_material_role(uuid) cascade;
  end if;
end $$;
create function creative_space_class(sid uuid) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
  select l.class_id from creative_class_links l where l.space_id=sid and creative_member_role(sid, true) is not null
$$;
revoke all on function creative_space_class(uuid) from public;
grant execute on function creative_space_class(uuid) to academy_app;
